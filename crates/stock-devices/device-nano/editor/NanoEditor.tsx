import css from "./NanoEditor.sass?inline"
import {asDefined, Range} from "@opendaw/lib-std"
import {createElement} from "@opendaw/lib-jsx"
import {Events, Html} from "@opendaw/lib-dom"
import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {DefaultFactory} from "@opendaw/plugin-ui"
import {Waveform} from "./Waveform"
import {MarkerDragging} from "./MarkerDragging"
import {WaveformZoom} from "./WaveformZoom"

const className = Html.adoptStyleSheet(css, "NanoEditor")

export default (context: PluginEditorContext): HTMLElement => {
    const {lifecycle, parameters, fields, ui, project, edit} = context
    const factory = DefaultFactory.of(context)
    const number = (path: string) => parameters.number(path)
    const file = fields.pointer("file")
    const input = (parameter: PluginEditorContext.Parameter<number>) =>
        factory.parameterLabel(parameter, {align: "end", flyout: true})
    const toggle = (path: string) => factory.checkbox(parameters.boolean(path), {icon: "Checkbox"},
        {framed: false, pointer: false, color: "shadow", activeColor: "green", className: "toggle"})
    const row = (parameter: PluginEditorContext.Parameter<number>, name?: string, second?: boolean) => [
        <div className={Html.buildClassList("name", second === true && "second")}>{name ?? parameter.name}</div>,
        input(parameter)
    ]
    const stack = (group: string, heading: string, upper: string, lower: string) => (
        <div className={`parameter-stack ${group}`}>
            <div className="label">{heading}</div>
            {row(number(upper))}
            {row(number(lower))}
        </div>
    )
    const fileNameLabel: HTMLElement = <span className="file-name"/>
    const browseButton: HTMLElement = <div>{factory.icon("AudioFile")}</div>
    const recordButton: HTMLElement = <div>{factory.icon("Microphone")}</div>
    const dropHint: HTMLElement = (
        <div className="drop-hint">
            <div className="buttons">{browseButton}{recordButton}</div>
            <span>drop audio here</span>
        </div>
    )
    const range = lifecycle.own(new Range())
    const waveform = factory.canvas(canvas => Waveform.paint(context, range, canvas))
    const playbackCanvas: HTMLCanvasElement = <canvas className="playheads"/>
    const display: HTMLElement = (
        <div className="display">
            {waveform.element}
            {playbackCanvas}
            {dropHint}
            {fileNameLabel}
        </div>
    )
    ui.sampleTarget(file, {drop: display, browse: browseButton, menu: display, record: recordButton})
    const playbackContext: CanvasRenderingContext2D = asDefined(playbackCanvas.getContext("2d"))
    lifecycle.ownAll(
        ui.tooltip(browseButton, () => "Browse sample"),
        ui.tooltip(recordButton, () => "Record sample"),
        project.subscribeAudioFile(file, state => {
            switch (state.type) {
                case "none":
                    range.showAll()
                    dropHint.classList.remove("hidden")
                    fileNameLabel.textContent = ""
                    break
                case "file":
                    range.showAll()
                    dropHint.classList.add("hidden")
                    fileNameLabel.textContent = state.name
                    break
                case "loaded":
                    project.audioFile(file).flatMap(audio => audio.info).ifSome(({numFrames}) =>
                        range.minimum = Math.min(1.0, WaveformZoom.MinimumFrames / numFrames))
                    fileNameLabel.textContent = state.name
                    break
                case "progress":
                    fileNameLabel.textContent = `Loading... (${Math.round(state.progress * 100.0)}%)`
                    break
                case "error":
                    fileNameLabel.textContent = state.reason
                    break
            }
            waveform.update()
        }),
        ...["sampleStart", "sampleEnd", "loopStart", "loopEnd", "loopFade"].map(path => number(path).subscribe(waveform.update)),
        parameters.boolean("loop").subscribe(waveform.update),
        MarkerDragging.attach(waveform.element, context, range),
        WaveformZoom.attach(waveform.element, range),
        range.subscribe(waveform.update),
        Events.subscribeDblDwn(waveform.element, () => range.showAll()),
        project.floats(1001, positions => {
            playbackCanvas.width = playbackCanvas.clientWidth
            playbackCanvas.height = playbackCanvas.clientHeight
            project.audioFile(file).flatMap(audio => audio.info).ifSome(({numFrames}) => {
                playbackContext.fillStyle = context.theme.color("blue")
                for (const position of positions) {
                    if (position === -1) {break}
                    const x = WaveformZoom.toUnit(range, position / numFrames) * playbackCanvas.width
                    playbackContext.fillRect(Math.round(x), 0, 1, playbackCanvas.height)
                }
            })
        })
    )
    ui.deviceMenu(() => [{
        label: "Reverse", separatorBefore: true, action: () => edit(() => {
            const [sampleStart, sampleEnd] = [number("sampleStart"), number("sampleEnd")]
            const start = sampleStart.getValue()
            sampleStart.setValue(sampleEnd.getValue())
            sampleEnd.setValue(start)
        })
    }], {last: true})
    return (
        <div className={className}>
            {display}
            <div className="parameter-stack wide play">
                <div className="label">Play</div>
                {row(number("rootKey"))}
                {ui.parameter(factory.radioGroup(parameters.boolean("polyphone"),
                    [{value: false, label: "Mono"}, {value: true, label: "Poly"}], {className: "mode"}),
                    parameters.boolean("polyphone"), {change: false})}
                <div className="name">Fixed</div>
                {toggle("fixedPitch")}
                <div className="name second">Shot</div>
                {toggle("oneShot")}
            </div>
            {stack("pitch", "Pitch", "tune", "octave")}
            {stack("envelope", "Envelope", "attack", "release")}
            <div className="parameter-stack wide waveform">
                <div className="label">Waveform</div>
                {row(number("sampleStart"))}
                <div className="name second">Tail</div>
                {toggle("tail")}
                {row(number("sampleEnd"))}
            </div>
            <div className="parameter-stack wide loop">
                <div className="label">Loop</div>
                {row(number("loopStart"), "Start")}
                {row(number("loopFade"), "Fade", true)}
                {row(number("loopEnd"), "End")}
                <div className="name second">On</div>
                {toggle("loop")}
            </div>
            {stack("mix", "Mix", "volume", "panning")}
        </div>
    )
}
