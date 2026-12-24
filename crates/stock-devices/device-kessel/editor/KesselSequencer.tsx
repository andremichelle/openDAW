import {clamp, DefaultObservableValue, Func, int, isDefined, MutableObservableValue, ObservableValue, Observer, Terminable, Terminator} from "@opendaw/lib-std"
import {createElement} from "@opendaw/lib-jsx"
import {Events} from "@opendaw/lib-dom"
import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {DefaultFactory} from "@opendaw/plugin-ui"
import {HelpDialog} from "../../step-machine/editor/HelpDialog"
import {PianoRollButton} from "../../step-machine/editor/PianoRollButton"
import {KeyChoice} from "../../step-machine/editor/KeyChoice"
import {StepStrips} from "../../step-machine/editor/StepStrip"
import {KesselActions} from "./KesselActions"
import {KesselHelp} from "./KesselHelp"
import {KesselPattern} from "./KesselPattern"
import {KesselVoices} from "./KesselVoices"


/** the pads, step keys and pattern controls of one surface (the device or its window), working on one lane */
export class KesselSequencer {
    readonly lane: DefaultObservableValue<int>
    readonly pads: ReadonlyArray<HTMLElement>
    readonly steps: HTMLElement
    readonly #context: PluginEditorContext
    readonly #page: DefaultObservableValue<int>
    readonly #recording: DefaultObservableValue<boolean>

    constructor(context: PluginEditorContext) {
        const {lifecycle, project, fields} = context
        this.#context = context
        this.lane = lifecycle.own(new DefaultObservableValue<int>(0))
        this.#page = lifecycle.own(new DefaultObservableValue<int>(0))
        this.#recording = lifecycle.own(new DefaultObservableValue<boolean>(false))
        this.pads = [...KesselVoices.All, {short: "AC", name: "Accent"}].map(({short, name}, lane) => this.#pad(short, name, lane))
        const stepAt = (column: int) => this.#page.getValue() * 16 + column
        const wordAt = (column: int) => KesselPattern.stepOf(context, stepAt(column)).getValue()
        const isSet = (column: int) => KesselPattern.has(wordAt(column), this.lane.getValue())
        const stripLifecycle = lifecycle.own(new Terminator())
        const strip = StepStrips.create({
            lifecycle: stripLifecycle, isSet,
            view: column => ({
                on: isSet(column), accent: KesselPattern.has(wordAt(column), KesselVoices.Accent),
                beyond: stepAt(column) >= KesselPattern.lengthOf(context).getValue(), label: String(stepAt(column) + 1)
            }),
            set: (column, value, first) => KesselPattern.setHit(context, stepAt(column), this.lane.getValue(), value, first)
        })
        this.steps = strip.element
        const bind = StepStrips.rebinding(stripLifecycle, inner => {
            inner.own(KesselPattern.lengthOf(context).subscribe(strip.update))
            Array.from({length: 16}, (_, column) => inner.own(KesselPattern.stepOf(context, stepAt(column)).subscribe(strip.update)))
            strip.update()
        })
        lifecycle.ownAll(
            fields.number("patternIndex").catchupAndSubscribe(bind),
            this.#page.subscribe(bind),
            this.lane.catchupAndSubscribe(owner => {
                this.pads.forEach((pad, lane) => pad.classList.toggle("selected", lane === owner.getValue()))
                strip.update()
            }),
            project.integers(0, ([step]) => {
                strip.play(step - this.#page.getValue() * 16)
                const word = step < 0 ? 0 : KesselPattern.stepOf(context, step).getValue()
                this.pads.forEach((pad, lane) => pad.classList.toggle("hit", KesselPattern.has(word, lane)))
            })
        )
    }

    /** page, length, groove, record, the menu and the help */
    controls(): ReadonlyArray<HTMLElement> {
        const context = this.#context
        const factory = DefaultFactory.of(context)
        return [
            KeyChoice.ofValue(context.lifecycle.own(new Terminator()), this.#page, ["1–16", "17–32"]),
            <div className="field">
                <span>Length</span>
                {factory.numberInput(this.#lengthModel(), {guard: value => clamp(value, 1, KesselPattern.MaxSteps)})}
            </div>,
            factory.grooveButton(() => context.fields.pointer("groove"), "Groove", {framed: true, color: "purple"}),
            factory.checkbox(this.#recording, "Rec", {
                framed: true, color: "shadow", activeColor: "red", tooltip: "Tap the pads while playing to write steps"
            }),
            factory.menuButton(<span>Pattern</span>, () => KesselActions.entries(context, this.lane.getValue()), {color: "blue", tinyTriangle: true}),
            PianoRollButton.create(context, () => KesselActions.pattern(context)),
            HelpDialog.button(context, "Kessel", KesselHelp)
        ]
    }

    #pad(short: string, name: string, lane: int): HTMLElement {
        const {lifecycle, project, parameters} = this.#context
        const pad: HTMLElement = <div className="pad" title={name}>{short}</div>
        lifecycle.own(Events.subscribe(pad, "pointerdown", (event: PointerEvent) => {
            if (!Events.isPrimaryButton(event)) {return}
            this.lane.setValue(lane)
            const voice = KesselVoices.All.at(lane)
            if (!isDefined(voice)) {return}
            const {keys, sound} = voice
            const second = isDefined(sound) && parameters.number(sound.path).getValue() === 1
            // a hit played in sounds with the pattern from the next round on
            const note = project.audition(keys[second ? 1 : 0], KesselVoices.PlainVelocity)
            const release = Terminable.many(
                note, Events.subscribe(window, "pointerup", () => release.terminate()), Events.subscribe(window, "pointercancel", () => release.terminate()))
            if (this.#recording.getValue() && project.isPlaying.getValue()) {
                const length = KesselPattern.lengthOf(this.#context).getValue()
                const step = KesselPattern.nearestStep(project.position.getValue(), length)
                KesselPattern.setHit(this.#context, step, lane, true, true)
            }
        }))
        return pad
    }

    // the length of the shown pattern, following the pattern index
    #lengthModel(): MutableObservableValue<number> {
        const context = this.#context
        const subscribe: Func<Observer<ObservableValue<number>>, Terminable> = observer => {
            const inner = new Terminator()
            const bind = () => {
                inner.terminate()
                inner.own(KesselPattern.lengthOf(context).subscribe(() => observer(model)))
            }
            bind()
            return Terminable.many(inner, context.fields.number("patternIndex").subscribe(() => {
                bind()
                observer(model)
            }))
        }
        const model: MutableObservableValue<number> = {
            getValue: () => KesselPattern.lengthOf(context).getValue(),
            setValue: (value: number) => context.edit(() => KesselPattern.lengthOf(context).setValue(value)),
            subscribe,
            catchupAndSubscribe: observer => {
                observer(model)
                return subscribe(observer)
            }
        }
        return model
    }
}
