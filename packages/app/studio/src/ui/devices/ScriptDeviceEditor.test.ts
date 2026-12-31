// @vitest-environment jsdom

import {afterEach, beforeEach, describe, expect, it, vi} from "vitest"
import {DefaultObservableValue, Exec, MutableObservableOption, Notifier, Option, Procedure, Provider, Terminator, UUID} from "@opendaw/lib-std"
import {BoxEditing} from "@opendaw/lib-box"
import {IconSymbol} from "@opendaw/studio-enums"
import {ApparatDeviceBox, AudioUnitBox, WerkstattDeviceBox} from "@opendaw/studio-boxes"
import {ProjectSkeleton} from "@opendaw/studio-adapters"

// Live error 1464: a project with a script that does not parse opened with an error icon on the device,
// and the editor's own load of the same script was reported as an unhandled rejection.

const dialogInfo = vi.hoisted(() => vi.fn())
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
    Button: ({onClick}: {onClick: Exec}) => {
        const element = document.createElement("div")
        element.className = "toggle-editor"
        element.onclick = onClick
        return element
    },
    Checkbox: () => document.createElement("div"),
    Column: () => document.createElement("div")
}))
vi.mock("@/ui/devices/SampleSelector", () => ({SampleSelector: class {}, SampleSelectStrategy: {}}))
vi.mock("@/ui/components/dialogs", () => ({Dialogs: {info: dialogInfo}}))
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
    const engineMessages = new Notifier<string>()
    const lifecycle = new Terminator()
    const service = {
        project: {editing},
        audioContext: {audioWorklet: {addModule: () => Promise.resolve()}},
        engine: {subscribeDeviceMessage: (_uuid: string, listener: Procedure<string>) => engineMessages.subscribe(listener)},
        activeCodeEditor: new MutableObservableOption(),
        visibleCodeEditor: Option.None,
        openCodeEditor: vi.fn(),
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
    const engineSays = (message: string) => engineMessages.notify(message)
    const compileInEditor = (code: string): Promise<void> => {
        (element.querySelector(".toggle-editor") as HTMLElement).click()
        return service.openCodeEditor.mock.lastCall![0].handler.compile(code)
    }
    return {lifecycle, icon, change, engineSays, compileInEditor}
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

    // the engine never gets a Processor from a script that does not parse, and says so about a moment later
    it("keeps the syntax error when the engine reports the missing processor", async () => {
        const {lifecycle, icon, engineSays} = openEditor(stored(Broken))
        await settle()
        engineSays("No Processor registered")
        expect(icon.classList.contains("hidden")).toBe(false)
        expect(icon.title).toContain("SyntaxError")
        lifecycle.terminate()
    })

    it("shows the syntax error when the engine reports first", async () => {
        const {lifecycle, icon, engineSays} = openEditor(stored(Broken))
        engineSays("No Processor registered")
        await settle()
        expect(icon.title).toContain("SyntaxError")
        lifecycle.terminate()
    })

    it("shows engine messages for a script that loads", async () => {
        const {lifecycle, icon, engineSays} = openEditor(stored(Valid))
        await settle()
        engineSays("process threw")
        expect(icon.classList.contains("hidden")).toBe(false)
        expect(icon.title).toBe("process threw")
        lifecycle.terminate()
    })

    it("shows engine messages again once the script is repaired", async () => {
        const {lifecycle, icon, change, engineSays} = openEditor(stored(Broken))
        await settle()
        change(stored(Valid, 2))
        await settle()
        expect(icon.classList.contains("hidden")).toBe(true)
        engineSays("process threw")
        expect(icon.classList.contains("hidden")).toBe(false)
        expect(icon.title).toBe("process threw")
        lifecycle.terminate()
    })

    it("gives the dialog behind the icon the error of a refused compile", async () => {
        const {lifecycle, icon, compileInEditor} = openEditor(stored(Valid))
        await settle()
        await expect(compileInEditor(Broken)).rejects.toThrow(SyntaxError)
        expect(icon.classList.contains("hidden")).toBe(false)
        icon.click()
        expect(dialogInfo.mock.lastCall![0].message).toContain("SyntaxError")
        lifecycle.terminate()
    })
})
