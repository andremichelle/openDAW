import css from "./DevicePreviewPage.sass?inline"
import {asInstanceOf, Errors, isDefined, Nullable, Option, TimeSpan, UUID} from "@opendaw/lib-std"
import {createElement, PageContext, PageFactory} from "@opendaw/lib-jsx"
import {Html} from "@opendaw/lib-dom"
import {Promises, Wait} from "@opendaw/lib-runtime"
import {ApparatDeviceBox, SpielwerkDeviceBox, WerkstattDeviceBox} from "@opendaw/studio-boxes"
import {
    DeviceHost, Devices, InstrumentBox, InstrumentFactories, InstrumentFactory, PluginManifest, ScriptCompiler, WclapStatus
} from "@opendaw/studio-adapters"
import {
    EffectBox, EffectFactories, EffectFactory, PluginFactories, PluginPackages, Project, WclapBoxes, WclapBundles,
    WclapStates, WclapStorage
} from "@opendaw/studio-core"
import {StudioService} from "@/service/StudioService.ts"
import {WclapDescriber} from "@/service/WclapDescriber"
import {DevicePanel} from "@/ui/devices/panel/DevicePanel"
import {ScriptCompilers} from "@/ui/devices/ScriptCompilers"

const className = Html.adoptStyleSheet(css, "DevicePreviewPage")

const SettleTimeout = TimeSpan.seconds(10)
const LoadTimeout = TimeSpan.seconds(20)

export type DevicePreviewTarget = "apparat" | "werkstatt" | "spielwerk"

export type DevicePreviewPluginFormat = "wclap" | "odplug"

export type DevicePreviewResult =
    | { readonly status: "ready", readonly selector: string }
    | { readonly status: "error", readonly message: string }

declare global {
    interface Window {
        openDAWDevicePreview?: (target: DevicePreviewTarget, source: string) => Promise<DevicePreviewResult>
        openDAWDevicePreviewPlugin?: (format: DevicePreviewPluginFormat, base64: string) => Promise<DevicePreviewResult>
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
    const settle = async (selector: string, framed: boolean = false): Promise<Option<HTMLElement>> => {
        const deadline = performance.now() + SettleTimeout.millis()
        while (performance.now() < deadline) {
            const device: Nullable<HTMLElement> = element.querySelector<HTMLElement>(selector)
            const frames = device === null ? [] : Array.from(device.querySelectorAll("iframe"))
            if (device !== null && (!framed || frames.length > 0) && frames.every(frame => frame.dataset.ready === "true")) {
                await Wait.frames(2)
                return Option.wrap(device)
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
        const selector = `.${className} ${containerOf[target]} > div:has(> header)`
        return (await settle(selector)).match<DevicePreviewResult>({
            none: () => ({status: "error", message: "The device did not finish drawing"}),
            some: device => device.querySelector(".header-tools > .error:not(.hidden)") === null
                ? {status: "ready", selector}
                : {status: "error", message: "The script reports an error"}
        })
    }
    const drawn = async (kind: PluginKind, framed: boolean): Promise<DevicePreviewResult> => {
        // an odPlug device sits in a lazy editor
        const selector = `.${className} ${pluginContainerOf[kind]} div:has(> header)`
        return (await settle(selector, framed)).match<DevicePreviewResult>({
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
    lifecycle.own({
        terminate: () => {
            delete window.openDAWDevicePreview
            delete window.openDAWDevicePreviewPlugin
        }
    })
    return element
}
