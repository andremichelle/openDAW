import {RouteLocation} from "@opendaw/lib-jsx"
import {isDefined, Option, panic, Provider, RuntimeNotifier, Terminator, tryCatch} from "@opendaw/lib-std"
import {AnimationFrame, Events} from "@opendaw/lib-dom"
import {Project} from "@opendaw/studio-core"
import {StudioService} from "@/service/StudioService"
import {Dialogs} from "@/ui/components/dialogs"
import {Surface} from "@/ui/surface/Surface"
import {CardLayout, centerCard, frameRect, placeCard, Rect, Size} from "@/ui/tour/TourPlacement"
import {Tutorial} from "./Tutorial"
import {TutorialCard, TutorialCardContent} from "./TutorialCard"
import {TutorialMenuPlacement} from "./TutorialMenuPlacement"
import {TutorialParameters} from "./TutorialParameters"
import {TutorialRoute} from "./TutorialRoute"
import {TutorialSession} from "./TutorialSession"
import {TutorialSettings} from "./TutorialSettings"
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

export type TutorialStart =
    | { readonly type: "started" }
    | { readonly type: "mismatch", readonly error: unknown }
    | { readonly type: "cancelled" }

export namespace TutorialPlayer {
    // in a new project, "page" is empty for a tutorial that is not on the community
    export const start = async (service: StudioService, tutorial: Tutorial, page: string,
                                onDone: Provider<Promise<void>> = () => Promise.resolve()): Promise<TutorialStart> => {
        const mismatch = TutorialParameters.findError(service, tutorial)
        if (mismatch.nonEmpty()) {
            console.warn(mismatch.unwrap())
            return {type: "mismatch", error: mismatch.unwrap()}
        }
        if (!await service.newProject()) {return {type: "cancelled"}}
        state.run.ifSome(run => run.finish())
        state.run = Option.wrap(new Run(service, tutorial, page, onDone))
        TutorialSession.active.setValue(true)
        return {type: "started"}
    }

    export const open = async (service: StudioService, uuid: string): Promise<void> => {
        const loading = await Tutorials.load(uuid)
        // the user went somewhere else in the meantime
        if (RouteLocation.get().path !== TutorialRoute.of(uuid)) {return}
        if (loading.type !== "loaded") {
            RouteLocation.get().replaceWith(service.hasProfile ? "/create" : "/")
            await RuntimeNotifier.info({headline: "Tutorial", message: Failures[loading.type]})
            return
        }
        const {type} = await start(service, loading.tutorial, loading.page, () => Tutorials.reportDone(uuid))
        if (type === "mismatch") {
            RouteLocation.get().replaceWith(service.hasProfile ? "/create" : "/")
            await RuntimeNotifier.info({headline: "Tutorial", message: "This tutorial does not work with this version of the studio."})
            return
        }
        if (type === "cancelled") {RouteLocation.get().replaceWith("/create")}
    }

    const state: { run: Option<Run> } = {run: Option.None}

    class Run {
        readonly #service: StudioService
        readonly #tutorial: Tutorial
        readonly #page: string
        readonly #onDone: Provider<Promise<void>>
        readonly #project: Project
        readonly #terminator: Terminator
        readonly #settings: TutorialSettings
        readonly #state: TutorialState
        readonly #stages: TutorialStages

        #position: Option<TutorialPosition> = Option.None
        #isFinished: boolean = false
        #isReporting: boolean = false
        // the music played since the open step asked to listen
        #isHeard: boolean = false
        #isPressed: boolean = false
        #card: Option<{ readonly card: TutorialCard, readonly parent: Element }> = Option.None
        #highlight: Option<TutorialHighlight> = Option.None
        #browser: Option<DeviceBrowserTarget> = Option.None
        #revealed: string = ""
        #shown: string = ""

        constructor(service: StudioService,
                    tutorial: Tutorial,
                    page: string,
                    onDone: Provider<Promise<void>>) {
            this.#service = service
            this.#tutorial = tutorial
            this.#page = page
            this.#onDone = onDone
            this.#project = service.project
            this.#terminator = new Terminator()
            this.#settings = new TutorialSettings()
            this.#state = new TutorialState(this.#project, tutorial)
            this.#stages = new TutorialStages(service, this.#state, this.#settings)
            this.#terminator.ownAll(
                service.projectProfileService.subscribe(optProfile => {
                    if (optProfile.mapOr(({project}) => project === this.#project, false)) {return}
                    // "Save As" opens a copy, it has the same boxes
                    const isCopy = optProfile.mapOr(({project: {rootBox}}) => rootBox.address.equals(this.#project.rootBox.address), false)
                    if (isCopy && !this.#isFinished) {
                        RuntimeNotifier.notify({message: "The tutorial ended because you saved a copy. The copy is open now.", icon: "Info"})
                    }
                    this.finish()
                }),
                AnimationFrame.add(() => this.#update()),
                Events.subscribe(window, "pointerdown", () => {this.#isPressed = true}, {capture: true}),
                Events.subscribe(window, "pointermove", ({buttons}) => {this.#isPressed &&= buttons !== 0}, {capture: true}),
                Events.subscribe(window, "pointerup", () => {this.#isPressed = false}, {capture: true}),
                Events.subscribe(window, "pointercancel", () => {this.#isPressed = false}, {capture: true}),
                {terminate: () => this.#settings.restore()}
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
            // a step that changes the view while the user drags would move the target away
            if (!state.run.contains(this) || this.#isPressed) {return}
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
            if (!this.#isFinished) {this.#followBrowser()}
            const position = this.#isFinished ? Option.None : this.#findStep()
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
                        headline, text, closeLabel: "Quit", isCloseFaint: true, hasNext: this.#isHeard, isBusy: false, likePage: "",
                        status: steps > 1 ? `${part}, step ${step + 1} of ${steps}` : part
                    })
                }
            })
        }

        // music that plays already is heard, only a step that is open waits for "Next"
        #findStep(): Option<TutorialPosition> {
            const position = this.#state.find(TutorialTargets.deviceBrowser.nonEmpty())
            const isHeard = this.#service.engine.isPlaying.getValue() && !position.equals(this.#position)
                && position.mapOr(({action}) => action.type === "listen", false)
            if (!isHeard) {return position}
            position.ifSome(position => this.#state.markConfirmed(position))
            return this.#findStep()
        }

        // the next opening would pick the only match of a search that is still there
        #followBrowser(): void {
            const browser = Option.wrap(TutorialTargets.deviceBrowser.unwrapOrUndefined())
            if (browser.equals(this.#browser)) {return}
            this.#browser.ifSome(browser => this.#settings.showAll(browser))
            browser.ifSome(browser => this.#settings.showAll(browser))
            this.#browser = browser
        }

        #close(): void {
            if (!this.#isFinished) {
                this.#isFinished = true
                this.#settings.restore()
                this.#isReporting = true
                this.#onDone().finally(() => {this.#isReporting = false}).then()
            }
            this.#present({
                hint: this.#service.engine.isPlaying.getValue() ? "Press the space bar to stop the music." : "Press the space bar to hear it again.",
                highlight: this.#highlight.flatMap(highlight => highlight.dialog.isEmpty()
                    ? Option.wrap({...highlight, ring: Option.None}) : Option.None), reveal: Option.None
            }, {
                headline: "Done", text: this.#tutorial.closing, closeLabel: "Close", isCloseFaint: false, hasNext: false, status: "",
                isBusy: this.#isReporting, likePage: this.#page
            })
        }

        async #quit(origin: Element): Promise<void> {
            const approved = this.#isFinished || await Dialogs.approve({
                headline: "Quit Tutorial?",
                message: "Your project stays open. The tutorial starts from the beginning next time.",
                approveText: "Quit",
                cancelText: "Continue",
                reverse: false,
                origin
            })
            if (approved) {this.finish()}
        }

        #next(): void {
            this.#position.ifSome(position => this.#state.markConfirmed(position))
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
            // reading the flyout of the surface would close the menu
            const menu = Option.wrap(surface.owner.document.querySelector("nav[data-menu-group-id]"))
                .map(element => element.getBoundingClientRect()).unwrapOrUndefined()
            const pluginWindow = Option.wrap(surface.owner.document.querySelector("[data-floating-window]:not(.inactive)"))
                .map(element => element.getBoundingClientRect()).unwrapOrUndefined()
            const shown = JSON.stringify([content, hint, ring, around, viewport, menu, pluginWindow])
            if (shown === this.#shown) {return}
            this.#shown = shown
            card.update({...content, hint})
            const size = card.measure()
            const layout = highlight.mapOr(target => placeBeside(target, size, viewport), () => centerCard(size, viewport))
            card.layout(
                isDefined(menu) ? TutorialMenuPlacement.avoid(layout, size, menu, viewport)
                    : isDefined(pluginWindow) ? TutorialMenuPlacement.avoidWindow(layout, size, pluginWindow, viewport, ring) : layout,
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
