import {RouteLocation} from "@opendaw/lib-jsx"
import {int, isDefined, Option, RuntimeNotifier, Terminator} from "@opendaw/lib-std"
import {AnimationFrame} from "@opendaw/lib-dom"
import {AudioUnitBox, NoteRegionBox} from "@opendaw/studio-boxes"
import {Project} from "@opendaw/studio-core"
import {StudioService} from "@/service/StudioService"
import {Surface} from "@/ui/surface/Surface"
import {centerCard, frameRect, placeCard} from "@/ui/tour/TourPlacement"
import {Tutorial, TutorialAction} from "./Tutorial"
import {TutorialCard} from "./TutorialCard"
import {TutorialChecks} from "./TutorialChecks"
import {TutorialHighlight, TutorialStage, TutorialStages} from "./TutorialStages"
import {TutorialTargets} from "./TutorialTargets"
import {Tutorials} from "./Tutorials"

export namespace TutorialPlayer {
    const RingPadding = 4

    export const isActive = (): boolean => state.run.nonEmpty()

    export const open = async (service: StudioService, slug: string): Promise<void> => {
        const tutorial = Tutorials.find(slug).unwrapOrUndefined()
        if (!isDefined(tutorial)) {
            RouteLocation.get().replaceWith(service.hasProfile ? "/create" : "/")
            await RuntimeNotifier.info({headline: "Tutorial", message: "There is no tutorial at this address."})
            return
        }
        if (!await service.newProject()) {
            RouteLocation.get().replaceWith("/create")
            return
        }
        state.run.ifSome(run => run.finish())
        state.run = Option.wrap(new Run(service, tutorial))
    }

    const state: { run: Option<Run> } = {run: Option.None}

    type RegionEntry = { readonly audioUnit: AudioUnitBox, readonly region: NoteRegionBox }

    class Run {
        readonly #service: StudioService
        readonly #tutorial: Tutorial
        readonly #project: Project
        readonly #terminator: Terminator
        readonly #instruments: Map<string, AudioUnitBox>
        readonly #regions: Map<string, RegionEntry>

        #index: int = 0
        #card: Option<{ readonly card: TutorialCard, readonly parent: Element }> = Option.None
        #highlight: Option<TutorialHighlight> = Option.None
        #shown: string = ""

        constructor(service: StudioService,
                    tutorial: Tutorial) {
            this.#service = service
            this.#tutorial = tutorial
            this.#project = service.project
            this.#terminator = new Terminator()
            this.#instruments = new Map()
            this.#regions = new Map()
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
            this.#terminator.terminate()
            this.#card.ifSome(({card}) => card.remove())
            this.#card = Option.None
        }

        #update(): void {
            if (!state.run.contains(this)) {return}
            const {steps, closing} = this.#tutorial
            // undo can take away what an earlier step made
            const lost = steps.slice(0, this.#index).findIndex(({action}) => this.#isLost(action))
            if (lost !== -1) {this.#index = lost}
            if (this.#index === steps.length) {
                this.#present({hint: "", highlight: this.#highlight.map(highlight => ({...highlight, ring: Option.None}))},
                    "Done", closing, "Close")
                return
            }
            const {headline, text, action} = steps[this.#index]
            this.#evaluate(action).match({
                none: () => {this.#index++},
                some: stage => this.#present(stage, headline, text, "Stop")
            })
        }

        #isLost(action: TutorialAction): boolean {
            switch (action.type) {
                case "add-instrument":
                    return !this.#instrument(action.as).isAttached()
                case "create-region":
                    return !this.#region(action.as).region.isAttached()
                case "draw-notes":
                case "play":
                    return false
            }
        }

        // none when the step is done
        #evaluate(action: TutorialAction): Option<TutorialStage> {
            switch (action.type) {
                case "add-instrument": {
                    const audioUnit = TutorialTargets.deviceBrowser.isEmpty()
                        ? TutorialChecks.findInstrument(this.#project, action.instrument) : Option.None
                    audioUnit.ifSome(box => {this.#instruments.set(action.as, box)})
                    return audioUnit.nonEmpty() ? Option.None : Option.wrap(TutorialStages.addInstrument(action.instrument))
                }
                case "create-region": {
                    const audioUnit = this.#instrument(action.instrument)
                    const position = TutorialChecks.barStart(this.#project.timelineBoxAdapter.signatureTrack, action.bar)
                    const region = TutorialChecks.findRegion(audioUnit, position)
                    region.ifSome(region => {this.#regions.set(action.as, {audioUnit, region})})
                    return region.nonEmpty() ? Option.None
                        : Option.wrap(TutorialStages.createRegion(this.#service, audioUnit, position))
                }
                case "draw-notes": {
                    const {audioUnit, region} = this.#region(action.region)
                    return TutorialChecks.findIssue(region, action.notes)
                        .map(issue => TutorialStages.drawNote(audioUnit, region, issue))
                }
                case "play":
                    return this.#service.engine.isPlaying.getValue() ? Option.None : Option.wrap(TutorialStages.play())
            }
        }

        #instrument(name: string): AudioUnitBox {return Option.wrap(this.#instruments.get(name)).unwrap("tutorial instrument")}
        #region(name: string): RegionEntry {return Option.wrap(this.#regions.get(name)).unwrap("tutorial region")}

        #present({hint, highlight}: TutorialStage, headline: string, text: string, closeLabel: string): void {
            const dialog = highlight.flatMap(({dialog}) => dialog)
            if (dialog.mapOr(({open}) => !open, false)) {return}
            const surface = highlight.mapOr(({element}) => Surface.get(element), () => Surface.get())
            const viewport = {width: surface.width, height: surface.height}
            const ring = highlight.flatMap(({ring}) => ring).unwrapOrUndefined()
            const around = highlight.mapOr(({around}) => around, null)
            const parent = dialog.match<Element>({none: () => surface.floating, some: element => element})
            const card = this.#cardFor(parent, dialog.nonEmpty())
            const shown = JSON.stringify([this.#index, hint, ring, around, viewport])
            if (shown === this.#shown) {return}
            this.#shown = shown
            const {steps} = this.#tutorial
            card.update({
                headline, text, hint, closeLabel,
                status: `${Math.min(this.#index + 1, steps.length)} / ${steps.length}`
            })
            const size = card.measure()
            card.layout(
                highlight.mapOr(({around, placement}) => placeCard(around, size, viewport, placement), () => centerCard(size, viewport)),
                isDefined(ring) ? frameRect(ring, RingPadding, viewport) : undefined)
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
            const card = new TutorialCard({onClose: () => this.finish()})
            card.show(parent, isModal)
            this.#card = Option.wrap({card, parent})
            this.#shown = ""
            return card
        }
    }
}
