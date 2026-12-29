import css from "./DevicePreviewPage.sass?inline"
import {asInstanceOf, Errors, isDefined, Nullable, Option, TimeSpan, UUID} from "@opendaw/lib-std"
import {createElement, PageContext, PageFactory} from "@opendaw/lib-jsx"
import {Html} from "@opendaw/lib-dom"
import {Promises, Wait} from "@opendaw/lib-runtime"
import {ApparatDeviceBox, SpielwerkDeviceBox, WerkstattDeviceBox} from "@opendaw/studio-boxes"
import {
    DeviceHost, Devices, InstrumentBox, InstrumentFactories, InstrumentFactory, PluginManifest, PresetDecoder, PresetHeader,
    ScriptCompiler, WclapStatus
} from "@opendaw/studio-adapters"
import {
    EffectBox, EffectFactories, EffectFactory, PluginFactories, PluginPackages, PresetInspector, Project, WclapBoxes,
    WclapBundles, WclapStates, WclapStorage
} from "@opendaw/studio-core"
import {AudioFileBox, SoundfontFileBox} from "@opendaw/studio-boxes"
import {PresetApplication} from "@/ui/browse/PresetApplication"
import {StudioService} from "@/service/StudioService.ts"
import {WclapDescriber} from "@/service/WclapDescriber"
import {DevicePanel} from "@/ui/devices/panel/DevicePanel"
import {ScriptCompilers} from "@/ui/devices/ScriptCompilers"

const className = Html.adoptStyleSheet(css, "DevicePreviewPage")

const SettleTimeout = TimeSpan.seconds(10)
const LoadTimeout = TimeSpan.seconds(20)
// a panel is drawn once its size and its frames' sizes have held this long: a frame is ready before it tells its size
const SteadyTime = TimeSpan.millis(500)

export type DevicePreviewTarget = "apparat" | "werkstatt" | "spielwerk"

export type DevicePreviewPluginFormat = "wclap" | "odplug"

export type DevicePreviewResult =
    // `clip` (page pixels): the part to photograph, when it is less than the element (a preset's devices without
    // the empty rest of their row)
    | { readonly status: "ready", readonly selector: string, readonly clip?: DevicePreviewClip }
    | { readonly status: "error", readonly message: string }

export type DevicePreviewClip = { readonly x: number, readonly y: number, readonly width: number, readonly height: number }

// the rectangle around every device panel inside `area` (a panel is a div with its own header): the devices from
// the first one's left edge to the last one's right edge, without the empty slots and the row's free width
const panelsClipOf = (area: HTMLElement): Option<DevicePreviewClip> => {
    const rects = Array.from(area.querySelectorAll<HTMLElement>("div:has(> header)"))
        .map(panel => panel.getBoundingClientRect())
        .filter(rect => rect.width > 0 && rect.height > 0)
    if (rects.length === 0) {return Option.None}
    const left = Math.floor(Math.min(...rects.map(rect => rect.left)))
    const top = Math.floor(Math.min(...rects.map(rect => rect.top)))
    const right = Math.ceil(Math.max(...rects.map(rect => rect.right)))
    const bottom = Math.ceil(Math.max(...rects.map(rect => rect.bottom)))
    return Option.wrap({x: left + window.scrollX, y: top + window.scrollY, width: right - left, height: bottom - top})
}

declare global {
    interface Window {
        openDAWDevicePreview?: (target: DevicePreviewTarget, source: string) => Promise<DevicePreviewResult>
        openDAWDevicePreviewPlugin?: (format: DevicePreviewPluginFormat, base64: string) => Promise<DevicePreviewResult>
        // the .odplug files a preset plays, installed for this page before openDAWDevicePreviewPreset
        openDAWDevicePreviewInstall?: (archives: ReadonlyArray<string>) => Promise<void>
        // a preset (.odp) applied to an empty project, for its picture on the openDAW Community (plans/21-presets.md)
        openDAWDevicePreviewPreset?: (base64: string) => Promise<DevicePreviewResult>
    }
}

type PluginKind = PluginManifest["kind"]

const containerOf: Record<DevicePreviewTarget, string> = {
    apparat: "div.source-container", werkstatt: "div.audio-container", spielwerk: "div.midi-container"
}

const pluginContainerOf: Record<PluginKind, string> = {
    "instrument": "div.source-container", "audio-effect": "div.audio-container", "midi-effect": "div.midi-container"
}

const createDevice = (project: Project, target: DevicePreviewTarget): ScriptCompiler.ScriptDeviceBox => {
    const {api, boxAdapters, userEditingManager} = project
    const factory: InstrumentFactory = target === "apparat" ? InstrumentFactories.Apparat
        : target === "spielwerk" ? InstrumentFactories.Vaporisateur : InstrumentFactories.Tape
    const {audioUnitBox, instrumentBox} = api.createInstrument(factory)
    userEditingManager.audioUnit.edit(audioUnitBox.editing)
    if (target === "apparat") {return asInstanceOf(instrumentBox, ApparatDeviceBox)}
    const host = boxAdapters.adapterFor(audioUnitBox, Devices.isHost)
    const field = DeviceHost.chainFieldOf(host, target === "spielwerk" ? "midi" : "audio").unwrap("no effect chain")
    return target === "spielwerk"
        ? asInstanceOf(EffectFactories.MidiNamed.Spielwerk.create(project, field, 0), SpielwerkDeviceBox)
        : asInstanceOf(EffectFactories.AudioNamed.Werkstatt.create(project, field, 0), WerkstattDeviceBox)
}

// an effect goes on the chain of an instrument, placed as the script devices are
const createPluginDevice = (project: Project, kind: PluginKind,
                            instrument: InstrumentFactory, effect: EffectFactory): InstrumentBox | EffectBox => {
    const {api, boxAdapters, userEditingManager} = project
    const factory: InstrumentFactory = kind === "instrument" ? instrument
        : kind === "midi-effect" ? InstrumentFactories.Vaporisateur : InstrumentFactories.Tape
    const {audioUnitBox, instrumentBox} = api.createInstrument(factory)
    userEditingManager.audioUnit.edit(audioUnitBox.editing)
    if (kind === "instrument") {return instrumentBox}
    const host = boxAdapters.adapterFor(audioUnitBox, Devices.isHost)
    const field = DeviceHost.chainFieldOf(host, kind === "midi-effect" ? "midi" : "audio").unwrap("no effect chain")
    return effect.create(project, field, 0)
}

const configOf: Record<DevicePreviewTarget, ScriptCompiler.Config> = {
    apparat: ScriptCompilers.Apparat, werkstatt: ScriptCompilers.Werkstatt, spielwerk: ScriptCompilers.Spielwerk
}

const wclapKindOf: Record<WclapDescriber.Kind, PluginKind> = {
    "instrument": "instrument", "audio-effect": "audio-effect", "note-effect": "midi-effect"
}

const decode = (base64: string): ArrayBuffer => Uint8Array.from(atob(base64), char => char.charCodeAt(0)).buffer

// renders one script device or plugin for the community screenshots, driven by a headless browser through
// window.openDAWDevicePreview and window.openDAWDevicePreviewPlugin
export const DevicePreviewPage: PageFactory<StudioService> = ({lifecycle, service}: PageContext<StudioService>) => {
    const element: HTMLElement = <div className={className}/>
    // `sized`: every frame shows, none is still at its initial width of zero (a preset may hold minimized devices)
    const settle = async (selector: string, framed: boolean = false, sized: boolean = false): Promise<Option<HTMLElement>> => {
        const deadline = performance.now() + SettleTimeout.millis()
        const steady = {sizes: "", since: 0}
        while (performance.now() < deadline) {
            const device: Nullable<HTMLElement> = element.querySelector<HTMLElement>(selector)
            const frames = device === null ? [] : Array.from(device.querySelectorAll("iframe"))
            if (device !== null && (!framed || frames.length > 0)
                && frames.every(frame => frame.dataset.ready === "true" && (!sized || frame.offsetWidth > 0))) {
                const sizes = [device, ...frames].map(({offsetWidth, offsetHeight}) => `${offsetWidth}x${offsetHeight}`).join()
                if (sizes !== steady.sizes) {
                    Object.assign(steady, {sizes, since: performance.now()})
                } else if (performance.now() - steady.since >= SteadyTime.millis()) {
                    await Wait.frames(2)
                    return Option.wrap(device)
                }
            } else {
                steady.sizes = ""
            }
            await Wait.timeSpan(TimeSpan.millis(50))
        }
        return Option.None
    }
    const open = async (): Promise<boolean> => {
        if (service.hasProfile) {return false}
        await service.newProject()
        element.appendChild(<DevicePanel lifecycle={lifecycle} service={service}/>)
        return true
    }
    window.openDAWDevicePreview = async (target: DevicePreviewTarget, source: string): Promise<DevicePreviewResult> => {
        if (!await open()) {return {status: "error", message: "A preview page renders one device only"}}
        const {project} = service
        const compiler = ScriptCompiler.create(configOf[target])
        const userCode = compiler.stripHeader(source)
        const box = project.editing.modify(() => {
            const device = createDevice(project, target)
            device.code.setValue(userCode)
            return device
        }).unwrap("no device created")
        const compiled = await Promises.tryCatch(compiler.compile(service.audioContext, project.editing, box, userCode, true))
        if (compiled.status === "rejected") {return {status: "error", message: Errors.toString(compiled.error)}}
        // the device sits in a lazy editor
        const selector = `.${className} ${containerOf[target]} div:has(> header)`
        return (await settle(selector)).match<DevicePreviewResult>({
            none: () => ({status: "error", message: "The device did not finish drawing"}),
            some: device => device.querySelector(".header-tools > .error:not(.hidden)") === null
                ? {status: "ready", selector}
                : {status: "error", message: "The script reports an error"}
        })
    }
    const drawn = async (kind: PluginKind, framed: boolean): Promise<DevicePreviewResult> => {
        // an odPlug device sits in a lazy editor too
        const selector = `.${className} ${pluginContainerOf[kind]} div:has(> header)`
        return (await settle(selector, framed, true)).match<DevicePreviewResult>({
            none: () => ({status: "error", message: "The device did not finish drawing"}),
            some: () => ({status: "ready", selector})
        })
    }
    // the bundle is known under its hash url without storing it, as an import does before a plugin is picked
    const previewWclap = async (archive: ArrayBuffer): Promise<DevicePreviewResult> => {
        const url = await WclapStorage.urlFor(archive)
        await WclapBundles.register(url, archive)
        const [info] = await WclapDescriber.describe(url)
        if (!isDefined(info)) {return {status: "error", message: "The bundle holds no plugin"}}
        const kind = wclapKindOf[WclapDescriber.kindOf(info)]
        const {project, engine} = service
        const box = project.editing.modify(() => {
            const device = createPluginDevice(project, kind, InstrumentFactories.Wclap,
                kind === "midi-effect" ? EffectFactories.MidiNamed.WclapMidi : EffectFactories.AudioNamed.Wclap)
            if (!WclapBoxes.is(device)) {return Option.None}
            WclapStates.select(device, url, info.clapId)
            WclapStates.name(project, device, undefined, info.name)
            return Option.wrap(device)
        }).unwrap("no device created").unwrap("no WebCLAP device")
        const loaded = Promise.withResolvers<WclapStatus>()
        const subscription = engine.subscribeWclapStatus(UUID.toString(box.address.uuid), status => {
            if (status.state !== "loading") {loaded.resolve(status)}
        })
        engine.wclapRetry(url)
        const status = await Promises.tryCatch(Promises.timeout(loaded.promise, LoadTimeout, `${info.name} did not load in time`))
        subscription.terminate()
        if (status.status === "rejected") {return {status: "error", message: Errors.toString(status.error)}}
        if (status.value.state === "failed") {return {status: "error", message: `${info.name} did not load: ${status.value.message}`}}
        return drawn(kind, status.value.panel === true)
    }
    const previewPackage = async (archive: ArrayBuffer): Promise<DevicePreviewResult> => {
        const {manifest} = await PluginPackages.install(archive)
        const {project} = service
        project.editing.modify(() => createPluginDevice(project, manifest.kind,
            PluginFactories.instrument(manifest), PluginFactories.effect(manifest)))
        return drawn(manifest.kind, false)
    }
    window.openDAWDevicePreviewPlugin = async (format: DevicePreviewPluginFormat, base64: string): Promise<DevicePreviewResult> => {
        if (!await open()) {return {status: "error", message: "A preview page renders one device only"}}
        const archive = decode(base64)
        const result = await Promises.tryCatch(format === "wclap" ? previewWclap(archive) : previewPackage(archive))
        return result.status === "resolved" ? result.value : {status: "error", message: Errors.toString(result.error)}
    }
    // its samples and soundfonts loaded (or failed) before the picture, so their waveforms and names are drawn
    const samplesSettled = async (): Promise<void> => {
        const {project} = service
        const deadline = performance.now() + LoadTimeout.millis()
        const boxes = project.boxGraph.boxes()
        const loaders: ReadonlyArray<{ readonly state: { readonly type: string } }> = [
            ...boxes.filter((box): box is AudioFileBox => box instanceof AudioFileBox)
                .map(box => project.sampleManager.getOrCreate(box.address.uuid)),
            ...boxes.filter((box): box is SoundfontFileBox => box instanceof SoundfontFileBox)
                .map(box => project.soundfontManager.getOrCreate(box.address.uuid))
        ]
        while (performance.now() < deadline
        && loaders.some(({state}) => state.type !== "loaded" && state.type !== "error")) {
            await Wait.timeSpan(TimeSpan.millis(50))
        }
        // the panels show what has loaded once they have drawn again
        await Wait.frames(2)
    }
    // a rack or a single instrument replaces the audio unit of a new instrument; effects and chains go onto the chain
    // of a host, as the browser places them (DeviceSlot)
    const previewPreset = async (bytes: ArrayBuffer): Promise<DevicePreviewResult> => {
        const inspection = PresetInspector.inspect(new Uint8Array(bytes))
        if (inspection.isEmpty()) {return {status: "error", message: "This is no preset openDAW can read"}}
        const preset = inspection.unwrap()
        const prepared = await PresetApplication.prepareBytes(bytes)
        const {project} = service
        const attempt = project.editing.modify(() => {
            if (preset.category === "audio-unit") {
                const factory = PluginFactories.instrumentByKey(preset.instrument).unwrap(`${preset.instrument} is not installed`)
                const {audioUnitBox} = project.api.createInstrument(factory)
                project.userEditingManager.audioUnit.edit(audioUnitBox.editing)
                return PresetDecoder.replaceAudioUnit(prepared, audioUnitBox)
            }
            const midi = preset.category === "midi-effect" || preset.category === "midi-effect-chain"
            const host: InstrumentFactory = midi ? InstrumentFactories.Vaporisateur : InstrumentFactories.Tape
            const {audioUnitBox} = project.api.createInstrument(host)
            project.userEditingManager.audioUnit.edit(audioUnitBox.editing)
            const chainHost = project.boxAdapters.adapterFor(audioUnitBox, Devices.isHost)
            const field = DeviceHost.chainFieldOf(chainHost, midi ? "midi" : "audio").unwrap("no effect chain")
            return PresetDecoder.insertEffectChain(prepared, field, 0,
                midi ? PresetHeader.ChainKind.Midi : PresetHeader.ChainKind.Audio)
        })
        if (attempt.isEmpty() || attempt.unwrap().isFailure()) {
            return {status: "error", message: attempt.mapOr(result => `The preset could not be applied: ${result.failureReason()}`,
                "The preset could not be applied")}
        }
        project.loadScriptDevices()
        await samplesSettled()
        // a rack shows its whole unit; effects show their chain without the instrument that hosts them
        const midi = preset.category === "midi-effect" || preset.category === "midi-effect-chain"
        const selector = `.${className} div.${preset.category === "audio-unit" ? "containers" : midi ? "midi-container" : "audio-container"}`
        return (await settle(`${selector}:has(header)`)).match<DevicePreviewResult>({
            none: () => ({status: "error", message: "The devices did not finish drawing"}),
            // the picture: the devices alone, cropped to their panels (founder, 2026-12-09)
            some: area => panelsClipOf(area).match<DevicePreviewResult>({
                none: () => ({status: "ready", selector}),
                some: clip => ({status: "ready", selector, clip})
            })
        })
    }
    // the odPlugs a preset plays, for this page alone (nothing is stored)
    window.openDAWDevicePreviewInstall = async (archives: ReadonlyArray<string>): Promise<void> => {
        for (const archive of archives) {await PluginPackages.install(decode(archive))}
    }
    window.openDAWDevicePreviewPreset = async (base64: string): Promise<DevicePreviewResult> => {
        if (!await open()) {return {status: "error", message: "A preview page renders one device only"}}
        const result = await Promises.tryCatch(previewPreset(decode(base64)))
        return result.status === "resolved" ? result.value : {status: "error", message: Errors.toString(result.error)}
    }
    lifecycle.own({
        terminate: () => {
            delete window.openDAWDevicePreview
            delete window.openDAWDevicePreviewPlugin
            delete window.openDAWDevicePreviewInstall
            delete window.openDAWDevicePreviewPreset
        }
    })
    return element
}
