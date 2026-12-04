import css from "./ConvolverEditor.sass?inline"
import {createElement} from "@opendaw/lib-jsx"
import {Html} from "@opendaw/lib-dom"
import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {DefaultFactory} from "@opendaw/plugin-ui"

const className = Html.adoptStyleSheet(css, "ConvolverEditor")

// WASM CONTRACT: mirrors `MAX_IR_FRAMES` (crates/dsp/src/convolver), longer impulse responses are truncated
const MaxImpulseFrames = 770048
const LibraryPath: ReadonlyArray<string> = ["openDAW", "Impulse Responses"]

// Convolver's controls area: the impulse response drop zone and its duration, normalize and reverse, three knobs
export default (context: PluginEditorContext): HTMLElement => {
    const {lifecycle, parameters, fields, ui, project} = context
    const factory = DefaultFactory.of(context)
    const file = fields.pointer("file")
    const maxSeconds = MaxImpulseFrames / project.sampleRate
    const value: HTMLElement = <span className="value"/>
    const info: HTMLElement = <div className="info">{factory.column("Duration", value, {color: "cream"})}</div>
    lifecycle.ownAll(
        file.catchupAndSubscribe(() => project.audioFileSeconds(file).match({
            none: () => {
                value.textContent = "–"
                info.classList.remove("warning")
            },
            some: seconds => {
                const truncated = seconds > maxSeconds
                value.textContent = truncated ? "Truncated" : `${seconds.toFixed(1)} s`
                info.classList.toggle("warning", truncated)
            }
        })),
        ui.tooltip(info, () => info.classList.contains("warning")
            ? `Impulse responses longer than ${maxSeconds.toFixed(1)} s take too much CPU and are truncated`
            : `Impulse response duration (max ${maxSeconds.toFixed(1)} s)`)
    )
    ui.deviceMenu(() => [ui.libraryMenu(file, LibraryPath, {separatorBefore: true})], {last: true})
    const toggle = (name: string, title: string, icon: string, tooltip: string) =>
        factory.checkbox(fields.boolean(name), {icon}, {framed: false, color: "cream", activeColor: "blue", title, tooltip})
    return (
        <div className={className}>
            {ui.sampleDropZone(file, () => [ui.libraryMenu(file, LibraryPath)])}
            {info}
            <div className="toggles">
                {toggle("normalize", "Norm", "AutoGain", "Normalize impulse response")}
                {toggle("reverse", "Rev", "Backward", "Reverse impulse response")}
            </div>
            {["preDelay", "wet", "dry"].map(name => factory.knob(parameters.number(name)))}
        </div>
    )
}
