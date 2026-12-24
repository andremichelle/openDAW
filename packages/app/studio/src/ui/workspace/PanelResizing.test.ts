import {describe, expect, it} from "vitest"
import {ContentGlue} from "@/ui/workspace/ContentGlue.ts"
import {PanelContents} from "@/ui/workspace/PanelContents.tsx"
import {PanelResizing} from "@/ui/workspace/PanelResizing.ts"
import {Workspace} from "@/ui/workspace/Workspace.ts"

const at = (clientY: number) => ({clientX: 0, clientY, altKey: false, shiftKey: false, ctrlKey: false})
const panel = (minSize: number, flex: number, size: number, closed: boolean = false) => {
    const constrains: Workspace.FlexLayoutConstrains = {type: "flex", minSize, flex}
    return {constrains, closed, element: {clientHeight: size, clientWidth: size, style: {flexGrow: ""}}}
}
const drag = (panels: ReadonlyArray<ReturnType<typeof panel>>, border: number, delta: number): ReadonlyArray<number> => {
    const glues = panels.map(entry => ({element: entry.element, content: entry})) as unknown as ReadonlyArray<ContentGlue>
    const contents = {isClosed: ({closed}: {closed: boolean}) => closed} as unknown as PanelContents
    PanelResizing.begin(glues, border, contents, "vertical", at(100)).ifSome(process => process.update(at(100 + delta)))
    return panels.map(({constrains}) => constrains.flex)
}

describe("PanelResizing", () => {
    it("reaches past a closed panel", () => {
        const [timeline, editor, devices] = drag([panel(94, 2, 500), panel(248, 1, 18, true), panel(266, 0, 300)], 2, -100)
        expect(timeline).toBeCloseTo(1)
        expect(editor).toBe(1)
        expect(devices).toBeCloseTo(1)
    })
    it("takes the space of a further panel when the nearest is at its smallest", () => {
        const [timeline, editor] = drag([panel(94, 2, 500), panel(248, 1, 248), panel(266, 0, 300)], 2, -100)
        expect(timeline).toBeCloseTo(1)
        expect(editor).toBe(1)
    })
    it("stops at the smallest size", () => {
        const [timeline, devices] = drag([panel(94, 2, 500), panel(266, 0, 300)], 1, 300)
        expect(timeline).toBeCloseTo(534 / 800 * 2)
        expect(devices).toBeCloseTo(266 / 800 * 2)
    })
})
