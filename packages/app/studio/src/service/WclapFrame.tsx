import {AutomatableParameterFieldAdapter, Sample, WclapBundle} from "@opendaw/studio-adapters"
import {
    asInstanceOf, EmptyExec, Exec, isDefined, isNull, Option, Optional, RuntimeNotifier, Subscription, Terminable, Terminator, UUID,
    VitalSigns
} from "@opendaw/lib-std"
import {createElement} from "@opendaw/lib-jsx"
import {Events} from "@opendaw/lib-dom"
import {WavFile} from "@opendaw/lib-dsp"
import {AudioFileBox, WclapParameterBox, WclapSampleBox} from "@opendaw/studio-boxes"
import {Colors, IconSymbol} from "@opendaw/studio-enums"
import {ContextMenu, MenuItem, WclapGuis} from "@opendaw/studio-core"
import {FloatingTextInput} from "@/ui/components/FloatingTextInput.tsx"
import {Layers} from "@/ui/surface/Layers.tsx"
import {parameterContextItems} from "@/ui/menu/automation.ts"
import {DragAndDrop} from "@/ui/DragAndDrop"
import {SampleSelectStrategy} from "@/ui/devices/SampleSelector"
import {StudioService} from "@/service/StudioService"
import {WclapPageFiles} from "@/service/WclapPageFiles"
import type {WclapAdapter} from "@/service/WclapWindows"

const SAVE_DELAY_MS = 250
const MAX_MESSAGE_BYTES = 16 << 20
// separate plugin origin isolates third-party pages from the studio, empty = studio origin (dev only)
const FRAME_ORIGIN: string = import.meta.env.VITE_WCLAP_ORIGIN ?? ""
const FRAME_URL = `${FRAME_ORIGIN}${import.meta.env.BASE_URL}wclap-frame.html`

// `file:///bundle/html/index.html?x` and `/ui/index.html` both name a bundle-root path (query kept)
const pagePath = (uri: string): string =>
    uri.startsWith("file:") ? uri.replace(/^file:\/*/, "/").split("/").slice(2).join("/") : uri.replace(/^\//, "")

type FrameMessage =
    | { type: "wclap-message", bytes: ArrayBuffer }
    | { type: "wclap-contextmenu", x: number, y: number }
    | { type: "wclap-dblclick", x: number, y: number }
    | { type: "wclap-key", kind: "keydown" | "keyup", init: KeyboardEventInit }
    | { type: "wclap-error", message: string }
    | { type: "wclap-wheel", deltaX: number, deltaY: number, deltaMode: number }
    // the page puts a file into one of the plugin's sample slots (opendaw.samples/1), or empties it (no file)
    | { type: "wclap-sample", key: number, file?: File }
    // the plugin's page has loaded, the device preview waits for it (data-ready)
    | { type: "wclap-loaded" }

const isFrameMessage = (data: unknown): data is FrameMessage =>
    typeof data === "object" && data !== null && typeof Object(data).type === "string" && String(Object(data).type).startsWith("wclap-")

const isFrameReady = (data: unknown): boolean =>
    typeof data === "object" && data !== null && Object(data).type === "wclap-frame-ready"

export type WclapFrameConfig = {
    service: StudioService
    adapter: WclapAdapter
    bundle: WclapBundle
    uri: string
    // a reloaded frame needs a fresh gui session, answers its uri, empty when the plugin has no page anymore
    reload: () => Promise<string>
    reloaded: () => Promise<void>
    release: Exec
    lost: Exec
    scroll: (deltaX: number, deltaY: number, deltaMode: number) => void
    // the device panel shows through where the page draws nothing
    transparent?: boolean
}

export interface WclapFrame extends Terminable {
    readonly iframe: HTMLIFrameElement
    readonly isTerminated: boolean
    listen(owner: Window): Subscription
}

// One plugin page in the wclap-frame.html shim: the message port, page traffic, saves and the parameter menu
export const WclapFrame = ({service, adapter, bundle, uri, reload, reloaded, release, lost, scroll, transparent}: WclapFrameConfig): WclapFrame => {
    const {project, engine} = service
    const {editing, midiLearning} = project
    const uuid = adapter.uuid
    const uuidString = UUID.toString(uuid)
    const page = pagePath(uri)
    const iframe: HTMLIFrameElement = <iframe style={{border: "none"}}/>
    const frameOrigin = new URL(FRAME_URL, location.href).origin
    const terminator = new Terminator()
    const saveTimer: { id: Optional<ReturnType<typeof setTimeout>> } = {id: undefined}
    const scheduleSave = () => {
        if (isDefined(saveTimer.id)) {return}
        saveTimer.id = setTimeout(() => {
            saveTimer.id = undefined
            engine.wclapSaveState(uuid)
        }, SAVE_DELAY_MS)
    }
    const vitals = terminator.own(new VitalSigns())
    const connection = terminator.own(new Terminator())
    const link: { port: Option<MessagePort>, loads: number } = {port: Option.None, loads: 0}
    const post = (message: object): void => link.port.ifSome(port => port.postMessage(message))
    // in-page right-click and double-click go to the studio while the plugin reports a hovered parameter
    const menuParameter: { parameter: Optional<AutomatableParameterFieldAdapter> } = {parameter: undefined}
    const hoveredParameter = (): Optional<AutomatableParameterFieldAdapter> => {
        const paramId = WclapGuis.hoveredParam(uuidString)
        if (paramId < 0) {return undefined}
        const paramBox = adapter.box.parameters.pointerHub.incoming()
            .map(({box}) => asInstanceOf(box, WclapParameterBox))
            .find(paramBox => (paramBox.clapId.getValue() >>> 0) === paramId)
        if (!isDefined(paramBox)) {return undefined}
        return adapter.parameters.parameters().find(parameter => parameter.address.equals(paramBox.value.address))
    }
    // in the plugin's own units (value_to_text, text_to_value), the plain CLAP number where it has no text
    const enterValue = (paramId: number, parameter: AutomatableParameterFieldAdapter, x: number, y: number): void => {
        engine.wclapValueToText(uuid, paramId, parameter.getValue()).then(pluginText => {
            if (vitals.isTerminated) {return}
            const flyout = Layers.get(iframe).flyout
            const iframeRect = iframe.getBoundingClientRect()
            const flyoutRect = flyout.getBoundingClientRect()
            const printValue = parameter.getPrintValue()
            const ownText = pluginText.length > 0
            const resolvers = Promise.withResolvers<string>()
            resolvers.promise.then(text => (ownText ? engine.wclapTextToValue(uuid, paramId, text) : Promise.resolve(null))
                .then(value => {
                    editing.modify(() => isNull(value)
                        ? parameter.setPrintValue(text)
                        : parameter.setValue(parameter.valueMapping.clamp(value)))
                    editing.mark()
                }), EmptyExec)
            flyout.appendChild(
                <FloatingTextInput position={{x: iframeRect.left - flyoutRect.left + x, y: iframeRect.top - flyoutRect.top + y}}
                                   value={ownText ? pluginText : printValue.value}
                                   unit={ownText ? "" : printValue.unit}
                                   numeric={!ownText}
                                   resolvers={resolvers}/>
            )
        })
    }
    const onFrameMessage = (message: FrameMessage): void => {
        if (message.type === "wclap-message") {
            if (message.bytes.byteLength > MAX_MESSAGE_BYTES) {return}
            engine.wclapReceive(uuid, message.bytes)
            scheduleSave()
        } else if (message.type === "wclap-contextmenu") {
            menuParameter.parameter = hoveredParameter()
            if (!isDefined(menuParameter.parameter)) {return}
            const rect = iframe.getBoundingClientRect()
            iframe.dispatchEvent(new MouseEvent("contextmenu", {
                bubbles: true, cancelable: true, clientX: rect.left + message.x, clientY: rect.top + message.y
            }))
        } else if (message.type === "wclap-dblclick") {
            const parameter = hoveredParameter()
            if (isDefined(parameter)) {enterValue(WclapGuis.hoveredParam(uuidString), parameter, message.x, message.y)}
        } else if (message.type === "wclap-key") {
            globalThis.dispatchEvent(new KeyboardEvent(message.kind, message.init))
        } else if (message.type === "wclap-error") {
            RuntimeNotifier.notify({message: message.message, icon: "Warning"})
        } else if (message.type === "wclap-sample") {
            if (!Number.isInteger(message.key) || message.key < 0 || message.key > 0x7fffffff) {return}
            if (isDefined(message.file) && !(message.file instanceof File)) {return}
            assignSample(message.key, message.file).catch(reason =>
                RuntimeNotifier.notify({message: `Could not load ${message.file?.name ?? "the sample"}: ${reason}`, icon: "Warning"}))
        } else if (message.type === "wclap-wheel") {
            scroll(message.deltaX, message.deltaY, message.deltaMode)
        } else if (message.type === "wclap-loaded") {
            iframe.dataset.ready = "true"
        }
    }
    // a moved iframe reloads: the page gets a fresh gui session
    const reopen = async (port: MessagePort): Promise<void> => {
        const reopened = await reload()
        if (vitals.isTerminated) {return release()}
        if (!link.port.contains(port)) {return}
        if (reopened.length === 0) {return lost()}
        post({type: "wclap-open", uuid: uuidString, page: pagePath(reopened), files: WclapPageFiles.of(bundle), transparent: transparent === true})
        post({type: "wclap-hovered", hovered: WclapGuis.hoveredParam(uuidString) >= 0})
        return reloaded()
    }
    const connect = (port: MessagePort): void => {
        connection.terminate()
        delete iframe.dataset.ready
        link.port = Option.wrap(port)
        connection.ownAll(
            Events.subscribe(port, "message", (event: MessageEvent) => {if (isFrameMessage(event.data)) {onFrameMessage(event.data)}}),
            {terminate: () => {
                port.close()
                link.port = Option.None
            }}
        )
        port.start()
        if (link.loads++ === 0) {
            post({type: "wclap-open", uuid: uuidString, page, files: WclapPageFiles.of(bundle), transparent: transparent === true})
        } else {
            reopen(port).catch(error => RuntimeNotifier.notify({message: `Could not reconnect the plugin window: ${error}`, icon: "Warning"}))
        }
    }
    // a sample from the browser reaches the page as a dropped wav file: while it is dragged, the frame lets the
    // drag through to its parent, which relays the position and the file to the frame
    const dragging = terminator.own(new Terminator())
    // every other drag (preset, device) goes to the studio, the device panel replaces or inserts as usual
    const letThrough = (): void => {
        dragging.terminate()
        iframe.style.pointerEvents = "none"
        dragging.ownAll(
            {terminate: () => {iframe.style.pointerEvents = ""}},
            // no pointer event reaches the page while a drag runs, the first one after means it ended
            Events.subscribe(iframe.ownerDocument, "dragend", () => dragging.terminate(), {capture: true}),
            Events.subscribe(iframe.ownerDocument, "pointermove", () => dragging.terminate(), {capture: true})
        )
    }
    const framePoint = (event: DragEvent): Option<{ x: number, y: number }> => {
        const rect = iframe.getBoundingClientRect()
        const x = event.clientX - rect.left, y = event.clientY - rect.top
        return x >= 0 && y >= 0 && x < rect.width && y < rect.height ? Option.wrap({x, y}) : Option.None
    }
    // the last sample dropped from the studio's browser: the page sends it back as a file, it is linked, not imported
    const dropped: { sample: Option<{ sample: Sample, name: string, size: number }> } = {sample: Option.None}
    // A slot of the plugin's (a WclapSampleBox under the device's samples, by key) takes the file: the sample it was
    // dropped as, else the file imported into the studio's samples. Emptied, the slot stays: the engine tells the
    // plugin about a cleared file, not about a removed box.
    const assignSample = async (key: number, file: Optional<File>): Promise<void> => {
        const {boxGraph, editing} = project
        const deviceBox = adapter.box
        const slotOf = (): Optional<WclapSampleBox> => deviceBox.samples.pointerHub.incoming()
            .map(({box}) => box).filter(box => box instanceof WclapSampleBox)
            .find(box => box.index.getValue() === key)
        if (!isDefined(file)) {
            editing.modify(() => {
                const slot = slotOf()
                if (isDefined(slot)) {SampleSelectStrategy.clearPointer(slot.file)}
            })
            return
        }
        const known = dropped.sample.unwrapOrNull()
        const sample: Sample = isDefined(known) && known.name === file.name && known.size === file.size
            ? known.sample
            : await file.arrayBuffer().then(arrayBuffer => service.sampleService.importFile({name: file.name, arrayBuffer}))
        if (sample !== known?.sample) {project.trackUserCreatedSample(UUID.parse(sample.uuid))}
        if (!deviceBox.isAttached()) {return}
        editing.modify(() => {
            const uuid = UUID.parse(sample.uuid)
            const audioFile = boxGraph.findBox<AudioFileBox>(uuid).unwrapOrElse(() => AudioFileBox.create(boxGraph, uuid, box => {
                box.fileName.setValue(sample.name)
                box.endInSeconds.setValue(sample.duration)
            }))
            const slot = slotOf() ?? WclapSampleBox.create(boxGraph, UUID.generate(), box => {
                box.owner.refer(deviceBox.samples)
                box.index.setValue(key)
            })
            SampleSelectStrategy.changePointer(slot.file, Option.wrap(audioFile))
        })
    }
    const dropSample = (sample: Sample, x: number, y: number): void => {
        service.sampleManager.getAudioData(UUID.parse(sample.uuid)).then(audio => {
            const bytes = WavFile.encodeFloats({
                frames: audio.frames.slice(), sampleRate: audio.sampleRate,
                numberOfFrames: audio.numberOfFrames, numberOfChannels: audio.numberOfChannels
            })
            const file = new File([bytes], `${sample.name}.wav`, {type: "audio/wav"})
            dropped.sample = Option.wrap({sample, name: file.name, size: file.size})
            post({type: "wclap-drop", x, y, file})
        }, reason => RuntimeNotifier.notify({message: `Could not load ${sample.name}: ${reason}`, icon: "Warning"}))
    }
    const dragSample = (sample: Sample): void => {
        const parent = iframe.parentElement
        if (!isDefined(parent) || link.port.isEmpty()) {return}
        letThrough()
        const over = {inside: false}
        const leave = (): void => {
            if (!over.inside) {return}
            over.inside = false
            post({type: "wclap-drag-leave"})
        }
        dragging.ownAll(
            {terminate: leave},
            Events.subscribe(parent, "dragover", (event: DragEvent) => framePoint(event).match({
                none: leave,
                some: ({x, y}) => {
                    event.preventDefault()
                    if (isDefined(event.dataTransfer)) {event.dataTransfer.dropEffect = "copy"}
                    over.inside = true
                    post({type: "wclap-drag", x, y, name: sample.name})
                }
            })),
            Events.subscribe(parent, "dragleave", (event: DragEvent) => {if (framePoint(event).isEmpty()) {leave()}}),
            Events.subscribe(parent, "drop", (event: DragEvent) => {
                framePoint(event).ifSome(({x, y}) => {
                    event.preventDefault()
                    over.inside = false
                    dropSample(sample, x, y)
                })
                dragging.terminate()
            })
        )
    }
    terminator.ownAll(
        Events.subscribe(iframe.ownerDocument, "dragstart", () => DragAndDrop.current().ifSome(data => {
            if (data.type === "sample") {dragSample(data.sample)} else {letThrough()}
        })),
        WclapGuis.register(uuidString, bytes => post({type: "wclap-message", bytes})),
        WclapGuis.subscribeHovered(uuidString, paramId => post({type: "wclap-hovered", hovered: paramId >= 0})),
        ContextMenu.subscribe(iframe, collector => {
            const parameter = menuParameter.parameter
            if (!isDefined(parameter)) {return}
            const tracks = adapter.deviceHost().audioUnitBoxAdapter().tracks
            collector.addItems(MenuItem.header({label: parameter.name, icon: IconSymbol.WebClap, color: Colors.green}),
                ...parameterContextItems(editing, midiLearning, tracks, parameter))
        }),
        {
            terminate: () => {
                if (isDefined(saveTimer.id)) {clearTimeout(saveTimer.id)}
                engine.wclapSaveState(uuid)
                release()
            }
        }
    )
    iframe.src = FRAME_URL
    return {
        iframe,
        get isTerminated(): boolean {return vitals.isTerminated},
        listen: (owner: Window): Subscription => {
            connection.terminate()
            return Events.subscribe(owner, "message", (event: MessageEvent) => {
                if (event.source !== iframe.contentWindow || event.origin !== frameOrigin || !isFrameReady(event.data)) {return}
                const port = event.ports.at(0)
                if (isDefined(port)) {connect(port)}
            })
        },
        terminate: () => terminator.terminate()
    }
}
