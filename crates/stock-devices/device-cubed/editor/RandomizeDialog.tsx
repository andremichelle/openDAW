import css from "./RandomizeDialog.sass?inline"
import {
    clamp,
    DefaultObservableValue,
    int,
    MutableObservableValue,
    Procedure,
    Provider,
    StringMapping,
    unitValue
} from "@opendaw/lib-std"
import {createElement} from "@opendaw/lib-jsx"
import {Html} from "@opendaw/lib-dom"
import {Harmony, MidiKeys} from "@opendaw/lib-dsp"
import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {DefaultFactory} from "@opendaw/plugin-ui"
import {CubedContour, CubedRandomize, CubedRandomizeOptions} from "./CubedRandomize"

const className = Html.adoptStyleSheet(css, "CubedRandomizeDialog")

const Percent = StringMapping.percent({fractionDigits: 0})
const ContourLabels: Record<CubedContour, string> = {free: "Free", walk: "Walk", rise: "Rise", fall: "Fall"}

// the options of Cubed's randomizer in a dialog: Randomize rolls with them, Ok keeps them
export namespace RandomizeDialog {
    export const applyKey = (options: CubedRandomizeOptions, {root, bits}: Harmony.Key): CubedRandomizeOptions =>
        ({...options, root, scale: MidiKeys.StockScales.find(scale => scale.bits === bits) ?? options.scale})

    export const show = (context: PluginEditorContext,
                         options: CubedRandomizeOptions,
                         followKey: DefaultObservableValue<boolean>,
                         projectKey: Provider<Harmony.Key>,
                         randomize: Procedure<CubedRandomizeOptions>,
                         commit: Procedure<CubedRandomizeOptions>): void => {
        const scaleOf = (name: string): MidiKeys.PredefinedScale =>
            MidiKeys.StockScales.find(scale => scale.name === name) ?? options.scale
        // the dialog's values, read when a button is pressed
        const collected: { value: Provider<CubedRandomizeOptions> } = {value: () => options}
        const collect = (): CubedRandomizeOptions => collected.value()
        context.ui.dialog({
            headline: "Randomizer", icon: "Random", buttons: [
                {text: "Randomize", action: () => randomize(collect())},
                {text: "Ok", primary: true, action: close => {
                    commit(collect())
                    close()
                }}
            ]
        }, dialog => {
            const {lifecycle} = dialog
            const factory = DefaultFactory.of(dialog)
            const root = lifecycle.own(new DefaultObservableValue<int>(options.root))
            const scale = lifecycle.own(new DefaultObservableValue<string>(options.scale.name))
            const octave = lifecycle.own(new DefaultObservableValue<int>(options.octave))
            const octaves = lifecycle.own(new DefaultObservableValue<int>(options.octaves))
            const density = lifecycle.own(new DefaultObservableValue<unitValue>(options.density))
            const accent = lifecycle.own(new DefaultObservableValue<unitValue>(options.accent))
            const slide = lifecycle.own(new DefaultObservableValue<unitValue>(options.slide))
            const motif = lifecycle.own(new DefaultObservableValue<int>(options.motif))
            const contour = lifecycle.own(new DefaultObservableValue<int>(CubedRandomize.Contours.indexOf(options.contour)))
            const rootFirst = lifecycle.own(new DefaultObservableValue<boolean>(options.rootFirst))
            const syncing = {value: false}
            const syncKey = () => {
                if (!followKey.getValue()) {return}
                const synced = applyKey({...options, root: root.getValue(), scale: scaleOf(scale.getValue())}, projectKey())
                syncing.value = true
                root.setValue(synced.root)
                scale.setValue(synced.scale.name)
                syncing.value = false
            }
            const unfollow = () => {if (!syncing.value) {followKey.setValue(false)}}
            syncKey()
            lifecycle.ownAll(followKey.subscribe(syncKey), root.subscribe(unfollow), scale.subscribe(unfollow))
            collected.value = () => ({
                root: root.getValue(), scale: scaleOf(scale.getValue()), octave: octave.getValue(), octaves: octaves.getValue(),
                density: density.getValue(), accent: accent.getValue(), slide: slide.getValue(), motif: motif.getValue(),
                contour: CubedRandomize.Contours[contour.getValue()], rootFirst: rootFirst.getValue()
            })
            const percentInput = (model: MutableObservableValue<number>) => (
                <div className="percent">
                    {factory.numberInput(model, {strings: Percent, step: 0.05, guard: value => clamp(Math.round(value * 100) / 100, 0.0, 1.0)})}
                    <span className="unit">%</span>
                </div>
            )
            const checkbox = (model: MutableObservableValue<boolean>, tooltip?: string) => factory.checkbox(model, {icon: "Checkbox"},
                {color: "shadow", activeColor: "orange", framed: true, pointer: false, tooltip})
            return (
                <div className={className}>
                    <span>Root</span>
                    <div className="wide">
                        {factory.radioGroup(root, MidiKeys.Names.English.map((name, value) => ({value, label: name})), {framed: false})}
                    </div>
                    <span>Scale</span>
                    <div className="scale">
                        {factory.dropDown(scale, MidiKeys.StockScales.map(({name}) => name), {width: "7.5em", framed: false})}
                    </div>
                    <span>Project Key</span>
                    {checkbox(followKey, "Root and Scale follow the key at the play position")}
                    <span>Contour</span>
                    {factory.radioGroup(contour, CubedRandomize.Contours.map((value, index) => ({value: index, label: ContourLabels[value]})),
                        {framed: false})}
                    <span>Octave</span>
                    {factory.numberInput(octave, {guard: value => clamp(Math.round(value), 0, 7)})}
                    <span>Spanning</span>
                    {factory.numberInput(octaves, {guard: value => clamp(Math.round(value), 1, 4)})}
                    <span>Motif</span>
                    {factory.radioGroup(motif, CubedRandomize.Motifs.map(value => ({value, label: value === 0 ? "Off" : String(value)})),
                        {framed: false})}
                    <span>Density</span>
                    {percentInput(density)}
                    <span>Accent</span>
                    {percentInput(accent)}
                    <span>Slide</span>
                    {percentInput(slide)}
                    <span>Start on tonic</span>
                    {checkbox(rootFirst)}
                </div>
            )
        })
    }
}
