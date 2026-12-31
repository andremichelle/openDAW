// @vitest-environment jsdom

import {afterEach, beforeEach, describe, expect, it, vi} from "vitest"
import {DefaultObservableValue, MutableObservableOption, Notifier, Option, Provider, Terminable, Terminator, UUID} from "@opendaw/lib-std"
import {BoxEditing} from "@opendaw/lib-box"
import {IconSymbol} from "@opendaw/studio-enums"
import {ApparatDeviceBox, AudioUnitBox, WerkstattDeviceBox} from "@opendaw/studio-boxes"
import {ProjectSkeleton} from "@opendaw/studio-adapters"

// Live error 1464: a project with a script that does not parse opened with an error icon on the device,
// and the editor's own load of the same script was reported as an unhandled rejection.

vi.hoisted(() => {
    if (!("AudioWorkletNode" in globalThis)) {Reflect.set(globalThis, "AudioWorkletNode", class {})}
    CSSStyleSheet.prototype.replaceSync = () => {}
    Object.defineProperty(CSSStyleSheet.prototype, "cssRules", {get: () => [{}]})
    Reflect.set(document, "adoptedStyleSheets", [])
    Reflect.set(URL, "createObjectURL", () => "blob:script")
    Reflect.set(URL, "revokeObjectURL", () => {})
})
vi.mock("@/ui/devices/ScriptDeviceEditor.sass?inline", () => ({default: "component {}"}))
vi.mock("@/ui/devices/DeviceEditor.tsx", () => ({
    getColorFor: () => "white",
    DeviceEditor: ({populateHeader}: {populateHeader: Provider<ReadonlyArray<Element>>}) => {
        const element = document.createElement("div")
        element.append(...populateHeader())
        return element
    }
}))
vi.mock("@/ui/surface/Surface.tsx", () => ({Surface: {}}))
vi.mock("@/ui/devices/ControlBuilder", () => ({ControlBuilder: {}}))
vi.mock("@/ui/components/AutomationControl", () => ({AutomationControl: () => document.createElement("div")}))
vi.mock("@/ui/components/Icon", () => ({
    Icon: () => document.createElement("i"), IconCartridge: () => document.createElement("i")
}))
vi.mock("@opendaw/plugin-ui", async importOriginal => ({
    ...await importOriginal<typeof import("@opendaw/plugin-ui")>(),
    Button: () => document.createElement("div"),
    Checkbox: () => document.createElement("div"),
    Column: () => document.createElement("div")
}))
vi.mock("@/ui/devices/SampleSelector", () => ({SampleSelector: class {}, SampleSelectStrategy: {}}))
vi.mock("@/ui/components/dialogs", () => ({Dialogs: {}}))
vi.mock("@/ui/devices/SidechainSelector", () => ({SidechainSelector: () => document.createElement("div")}))
vi.mock("@/ui/devices/script-view/ScriptViews", () => ({ScriptViews: {}, ScriptWindows: {}}))
const {ScriptDeviceEditor} = await import("@/ui/devices/ScriptDeviceEditor")

const Valid = "class Processor {\n    count = 0;\n    * process() {}\n}"
const Broken = "class Processor {\n    count = 0\n    * process() {}\n}"
const stored = (code: string, update: number = 1): string => `// @werkstatt js 1 ${update}\n${code}`

const openEditor = (code: string, defaultCode: string = Valid) => {
    const {boxGraph, mandatoryBoxes: {rootBox, primaryAudioBusBox}} =
        ProjectSkeleton.empty({createOutputMaximizer: false, createDefaultUser: false})
    const editing = new BoxEditing(boxGraph)
    const box = editing.modify(() => {
        const unit = AudioUnitBox.create(boxGraph, UUID.generate(), box => {
            box.collection.refer(rootBox.audioUnits)
            box.output.refer(primaryAudioBusBox.input)
        })
        ApparatDeviceBox.create(boxGraph, UUID.generate(), box => box.host.refer(unit.input))
        return WerkstattDeviceBox.create(boxGraph, UUID.generate(), box => {
            box.host.refer(unit.audioEffects)
            box.code.setValue(code)
        })
    }).unwrap("device")
    const codeChanged = new Notifier<void>()
    const lifecycle = new Terminator()
    const service = {
        project: {editing},
        audioContext: {audioWorklet: {addModule: () => Promise.resolve()}},
        engine: {subscribeDeviceMessage: () => Terminable.Empty},
        activeCodeEditor: new MutableObservableOption(),
        visibleCodeEditor: Option.None,
        layout: {screen: new DefaultObservableValue(null)}
    }
    const config = {
        compiler: {headerTag: "werkstatt", registryName: "werkstattProcessors", functionName: "werkstatt"},
        defaultCode, icon: IconSymbol.Code
    }
    const element = ScriptDeviceEditor({
        lifecycle, service: service as any, adapter: {box, uuid: box.address.uuid, codeChanged} as any,
        deviceHost: {} as any, config: config as any
    }) as Element
    const icon = element.querySelector(".error") as HTMLElement
    const change = (code: string) => {
        editing.modify(() => box.code.setValue(code))
        codeChanged.notify()
    }
    return {lifecycle, icon, change}
}

const settle = () => new Promise(resolve => setTimeout(resolve, 10))

describe("ScriptDeviceEditor with a script that does not load", () => {
    const rejections: Array<unknown> = []
    const listener = (reason: unknown) => {rejections.push(reason)}
    beforeEach(() => {
        rejections.length = 0
        process.on("unhandledRejection", listener)
    })
    afterEach(() => {process.off("unhandledRejection", listener)})

    it("shows no error for a valid script", async () => {
        const {lifecycle, icon} = openEditor(stored(Valid))
        await settle()
        expect(icon.classList.contains("hidden")).toBe(true)
        expect(rejections).toEqual([])
        lifecycle.terminate()
    })

    it("shows the syntax error of the stored script on the device", async () => {
        const {lifecycle, icon} = openEditor(stored(Broken))
        await settle()
        expect(icon.classList.contains("hidden")).toBe(false)
        expect(icon.title).toContain("SyntaxError")
        expect(rejections).toEqual([])
        lifecycle.terminate()
    })

    it("shows the syntax error of a script that changes while the editor is open", async () => {
        const {lifecycle, icon, change} = openEditor(stored(Valid))
        await settle()
        change(stored(Broken, 2))
        await settle()
        expect(icon.classList.contains("hidden")).toBe(false)
        expect(icon.title).toContain("SyntaxError")
        change(stored(Valid, 3))
        await settle()
        expect(icon.classList.contains("hidden")).toBe(true)
        expect(rejections).toEqual([])
        lifecycle.terminate()
    })

    it("shows the error of a failed first compile", async () => {
        const {lifecycle, icon} = openEditor("", Broken)
        await settle()
        expect(icon.classList.contains("hidden")).toBe(false)
        expect(icon.title).toContain("SyntaxError")
        expect(rejections).toEqual([])
        lifecycle.terminate()
    })
})
