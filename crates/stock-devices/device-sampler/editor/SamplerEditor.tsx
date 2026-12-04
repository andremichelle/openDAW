import css from "./SamplerEditor.sass?inline"
import headerCss from "./SamplerHeaderButton.sass?inline"
import {createElement} from "@opendaw/lib-jsx"
import {Html} from "@opendaw/lib-dom"
import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {DefaultFactory} from "@opendaw/plugin-ui"
import {SamplerBoxes} from "./SamplerBoxes"
import {SamplerModulationList} from "./SamplerModulationList"
import {SamplerVoiceStacks} from "./SamplerVoiceStacks"
import {SamplerZoneEditor} from "./SamplerZoneEditor"
import {SamplerZones} from "./SamplerZones"

const className = Html.adoptStyleSheet(css, "SamplerEditor")
const headerClassName = Html.adoptStyleSheet(headerCss, "SamplerHeaderButton")

// The Sampler's controls area: the voice parameters and the modulation slots, its header opens the sample zone window
export default (context: PluginEditorContext): HTMLElement => {
    const {lifecycle, ui, edit} = context
    const factory = DefaultFactory.of(context)
    const access = SamplerBoxes.accessOf(context)
    const {stacks, highlight} = SamplerVoiceStacks.create(context)
    const openWindow = (): void => ui.window({title: "Sample Zones", icon: "Waveform", width: 1040, height: 556},
        windowContext => SamplerZoneEditor(windowContext))
    // 12px makes the button 18px high: at the header's 11px it is 16.5px and sits half a pixel off the icons
    const button = factory.button(<span className={headerClassName}>Editor</span>, openWindow,
        {framed: false, color: "green", activeColor: "bright", pointer: true})
    ui.header(button)
    const element: HTMLElement = (
        <div className={className}>
            <div className="stacks">{stacks.slice(0, 3)}</div>
            <div className="stacks">{stacks.slice(3)}</div>
            {SamplerModulationList.create(context, highlight)}
        </div>
    )
    lifecycle.own(ui.sampleDrop(element, element, () => samples => {
        if (samples.length === 0 || !context.box.isAttached()) {return}
        edit(() => {SamplerZones.addSamples(access, undefined, samples)})
    }))
    return element
}
