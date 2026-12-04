// The plugin documentation an AI agent reads from /docs/plugins/index.md: the guide, then the reference generated from
// the source, so it always shows the current format.
import {describe, expect, it} from "vitest"
import {renderPluginDocs} from "../../scripts/docs"

describe("plugin docs", () => {
    const docs = renderPluginDocs()

    it("starts with the guide", () => {
        expect(docs.startsWith("# openDAW plugins")).toBe(true)
    })

    it("lists the common device fields per kind with pointer names", () => {
        for (const kind of ["audio-effect", "midi-effect", "instrument"]) {expect(docs).toContain(`### ${kind}`)}
        expect(docs).toContain(`"pointerType": "AudioEffectHost"`)
        expect(docs).toContain(`"pointerType": "InstrumentHost"`)
        expect(docs).toContain(`"accepts":["Modulation","Automation","MIDIControl","MacroMapping"]`)
        expect(docs).not.toMatch(/"pointerType": \d/)
    })

    it("carries the schema format, the editor context and Fold's files", () => {
        expect(docs).toContain("export type ParameterSchema")
        expect(docs).toContain("export interface PluginEditorContext")
        expect(docs).toContain("`@opendaw/lib-jsx`")
        expect(docs).toContain(`"id": "opendaw.fold"`)
        expect(docs).toContain(`"name": "FoldDeviceBox"`)
        expect(docs).toContain("const factory = DefaultFactory.of(context)")
        expect(docs).toContain("export interface DefaultFactory")
    })
})
