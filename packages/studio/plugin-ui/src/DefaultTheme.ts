import {isDefined} from "@opendaw/lib-std"
import {Colors} from "@opendaw/studio-enums"
import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {DisplayPaint} from "./DisplayPaint"

export namespace DefaultTheme {
    export const of = (fontFamily: string): PluginEditorContext.Theme => ({
        color: (name, opacity, brightness) => {
            const color = isDefined(brightness) ? Colors[name].brightness(brightness) : Colors[name]
            return (isDefined(opacity) ? color.opacity(opacity) : color).toString()
        },
        display: opacity => DisplayPaint.strokeStyle(opacity),
        displayFill: () => DisplayPaint.fillStyle(),
        grid: opacity => DisplayPaint.gridStyle(opacity),
        font: (size, weight) => `${weight === true ? "bold " : typeof weight === "number" ? `${weight} ` : ""}${size}px ${fontFamily}, sans-serif`
    })
}
