import {isDefined, Option, tryCatch} from "@opendaw/lib-std"
import {PanelType} from "@/ui/workspace/PanelType.ts"

// which panels the user closed or opened, in this browser
export namespace PanelMemory {
    const Key = "panels-minimized"

    type Panels = Record<string, boolean>

    const isPanels = (value: unknown): value is Panels => typeof value === "object" && isDefined(value)
        && !Array.isArray(value) && Object.values(value).every(minimized => typeof minimized === "boolean")

    const read = (): Panels => {
        const result = tryCatch(() => JSON.parse(localStorage.getItem(Key) ?? "{}") as unknown)
        return result.status === "success" && isPanels(result.value) ? result.value : {}
    }

    export const isMinimized = (panelType: PanelType): Option<boolean> => Option.wrap(read()[PanelType[panelType]])

    export const setMinimized = (panelType: PanelType, minimized: boolean): void => {
        tryCatch(() => localStorage.setItem(Key, JSON.stringify({...read(), [PanelType[panelType]]: minimized})))
    }
}
