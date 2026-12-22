import {RouteLocation} from "@opendaw/lib-jsx"
import {isDefined, Option, panic, RuntimeNotifier, Terminator, tryCatch} from "@opendaw/lib-std"
import {AnimationFrame} from "@opendaw/lib-dom"
import {Project} from "@opendaw/studio-core"
import {StudioService} from "@/service/StudioService"
import {Surface} from "@/ui/surface/Surface"
import {CardLayout, centerCard, frameRect, placeCard, Rect, Size} from "@/ui/tour/TourPlacement"
import {Tutorial} from "./Tutorial"
import {TutorialCard, TutorialCardContent} from "./TutorialCard"
import {TutorialParameters} from "./TutorialParameters"
import {TutorialSession} from "./TutorialSession"
import {TutorialPosition, TutorialState} from "./TutorialState"
import {TutorialHighlight, TutorialStage, TutorialStages} from "./TutorialStages"
import {DeviceBrowserTarget, TutorialTargets} from "./TutorialTargets"
import {TutorialLoading, Tutorials} from "./Tutorials"

// outside of the whole area, pointing only at a frame
const placeBeside = ({around, ring, placement}: TutorialHighlight, size: Size, viewport: Size): CardLayout => {
    const anchor: Rect = ring.mapOr(({x, width}) => ({...around, x, width}), around)
    const layout = placeCard(anchor, size, viewport, placement)
    if (ring.isEmpty()) {return {...layout, side: undefined}}
    return layout.side === "above" || layout.side === "below" ? layout : placeCard(around, size, viewport, placement)
}

const Failures: Readonly<Record<Exclude<TutorialLoading["type"], "loaded">, string>> = {
    missing: "There is no tutorial at this address.",
    unreachable: "The tutorial could not be loaded. Check your connection and try again.",
    outdated: "This tutorial needs a newer version of the studio. Reload the page to update."
}

export namespace TutorialPlayer {
    export const open = async (service: StudioService, slug: string): Promise<void> => {
        const loading = await Tutorials.load(slug)
        if (loading.type !== "loaded") {
            RouteLocation.get().replaceWith(service.hasProfile ? "/create" : "/")
            await RuntimeNotifier.info({headline: "Tutorial", message: Failures[loading.type]})
            return
        }
        const mismatch = TutorialParameters.findError(service, loading.tutorial)
        if (mismatch.nonEmpty()) {
            console.warn(mismatch.unwrap())
            RouteLocation.get().replaceWith(service.hasProfile ? "/create" : "/")
            await RuntimeNotifier.info({headline: "Tutorial", message: "This tutorial does not work with this version of the studio."})
            return
        }
        if (!await service.newProject()) {
            RouteLocation.get().replaceWith("/create")
            return
        }
        state.run.ifSome(run => run.finish())
        state.run = Option.wrap(new Run(service, loading.tutorial, loading.page))
        TutorialSession.active.setValue(true)
    }

    const state: { run: Option<Run> } = {run: Option.None}

    class Run {
        readonly #service: StudioService
        readonly #tutorial: Tutorial
        readonly #page: string
        readonly #project: Project
        readonly #terminator: Terminator
        readonly #state: TutorialState
        readonly #stages: TutorialStages

        #position: Option<TutorialPosition> = Option.None
        #isFinished: boolean = false
        // the music played since the open step asked to listen
        #isHeard: boolean = false
        #card: Option<{ readonly card: TutorialCard, readonly parent: Element }> = Option.None
        #highlight: Option<TutorialHighlight> = Option.None
        #browser: Option<DeviceBrowserTarget> = Option.None
        #revealed: string = ""
        #shown: string = ""

        constructor(service: StudioService,
                    tutorial: Tutorial,
                    page: string) {
            this.#service = service
            this.#tutorial = tutorial
            this.#page = page
            this.#project = service.project
            this.#terminator = new Terminator()
            this.#state = new TutorialState(this.#project, tutorial)
            this.#stages = new TutorialStages(service, this.#state)
            this.#terminator.ownAll(
                service.projectProfileService.subscribe(optProfile => {
                    if (!optProfile.mapOr(({project}) => project === this.#project, false)) {this.finish()}
                }),
                AnimationFrame.add(() => this.#update())
            )
        }

        finish(): void {
            if (!state.run.contains(this)) {return}
            state.run = Option.None
            TutorialSession.active.setValue(false)
            this.#terminator.terminate()
            this.#card.ifSome(({card}) => card.remove())
            this.#card = Option.None
        }

        #update(): void {
            if (!state.run.contains(this)) {return}
            const {status, error} = tryCatch(() => this.#advance())
            if (status === "failure") {this.#fail(error).then()}
        }

        // an error thrown in the frame loop would end the studio, a rejection is only reported
        async #fail(error: unknown): Promise<void> {
            this.finish()
            RuntimeNotifier.info({
                headline: "Tutorial", message: "The tutorial stopped because of an error. Your project stays open."
            }).then()
            return panic(error)
        }

        #advance(): void {
            this.#followBrowser()
            const position = this.#isFinished ? Option.None : this.#state.find(TutorialTargets.deviceBrowser.nonEmpty())
            if (!position.equals(this.#position)) {
                this.#position = position
                this.#isHeard = false
                this.#revealed = ""
            }
            position.match({
                none: () => this.#close(),
                some: position => {
                    const {chapter, chapters, step, steps, headline, text, action} = position
                    const isPlaying = this.#service.engine.isPlaying.getValue()
                    this.#isHeard ||= action.type === "listen" && isPlaying
                    const part = `Part ${chapter + 1} of ${chapters}`
                    this.#present(this.#stages.of(position), {
                        headline, text, closeLabel: "Quit", hasNext: this.#isHeard, likePage: "",
                        status: steps > 1 ? `${part}, step ${step + 1} of ${steps}` : part
                    })
                }
            })
        }

        // the next opening would pick the only match of a search that is still there
        #followBrowser(): void {
            const browser = Option.wrap(TutorialTargets.deviceBrowser.unwrapOrUndefined())
            if (browser.equals(this.#browser)) {return}
            this.#browser.ifSome(({showAll}) => showAll())
            this.#browser = browser
        }

        #close(): void {
            this.#isFinished = true
            this.#present({
                hint: this.#service.engine.isPlaying.getValue() ? "Press the space bar to stop the music." : "Press the space bar to hear it again.",
                highlight: this.#highlight.map(highlight => ({...highlight, ring: Option.None})), reveal: Option.None
            }, {
                headline: "Done", text: this.#tutorial.closing, closeLabel: "Close", hasNext: false, status: "",
                likePage: this.#page
            })
        }

        async #quit(origin: Element): Promise<void> {
            const approved = this.#isFinished || await RuntimeNotifier.approve({
                headline: "Quit Tutorial?",
                message: "Your project stays open. The tutorial starts from the beginning next time.",
                approveText: "Quit",
                cancelText: "Continue",
                origin
            })
            if (approved) {this.finish()}
        }

        #next(): void {
            this.#position.ifSome(position => this.#state.markHeard(position))
        }

        #present({hint, highlight, reveal}: TutorialStage, content: Omit<TutorialCardContent, "hint">): void {
            const dialog = highlight.flatMap(({dialog}) => dialog)
            if (dialog.mapOr(({open}) => !open, false)) {return}
            const surface = highlight.mapOr(({element}) => Surface.get(element), () => Surface.get())
            const viewport = {width: surface.width, height: surface.height}
            const ring = highlight.flatMap(({ring}) => ring).unwrapOrUndefined()
            const around = highlight.mapOr(({around}) => around, null)
            const parent = dialog.match<Element>({none: () => surface.floating, some: element => element})
            const card = this.#cardFor(parent, dialog.nonEmpty())
            reveal.ifSome(({key, run}) => {
                if (key === this.#revealed) {return}
                this.#revealed = key
                run()
            })
            const shown = JSON.stringify([content, hint, ring, around, viewport])
            if (shown === this.#shown) {return}
            this.#shown = shown
            card.update({...content, hint})
            const size = card.measure()
            card.layout(
                highlight.mapOr(target => placeBeside(target, size, viewport), () => centerCard(size, viewport)),
                isDefined(ring) ? frameRect(ring, TutorialStages.RingPadding, viewport) : undefined)
            const element = highlight.map(({element}) => element)
            if (dialog.nonEmpty() && !element.equals(this.#highlight.map(({element}) => element))) {
                element.ifSome(target => target.scrollIntoView({block: "nearest"}))
            }
            this.#highlight = highlight
        }

        #cardFor(parent: Element, isModal: boolean): TutorialCard {
            const existing = this.#card.unwrapOrUndefined()
            if (isDefined(existing) && existing.parent === parent) {return existing.card}
            this.#card.ifSome(({card}) => card.remove())
            const card = new TutorialCard({onClose: () => this.#quit(parent), onNext: () => this.#next()})
            card.show(parent, isModal)
            this.#card = Option.wrap({card, parent})
            this.#shown = ""
            this.#revealed = ""
            return card
        }
    }
}
