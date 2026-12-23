import {asDefined} from "@opendaw/lib-std"
import {IconSymbol} from "@opendaw/studio-enums"
import {CssUtils} from "@opendaw/lib-dom"

const iconSymbolToCursor = (symbol: IconSymbol, hotspotX: number, hotspotY: number, fallback: CssUtils.Cursor = "auto") => {
    const cursor: Element = asDefined(document.getElementById(
        IconSymbol.toName(symbol)), `Could not find ${IconSymbol.toName(symbol)}`)
        .cloneNode(true) as Element
    cursor.removeAttribute("id")
    cursor.setAttribute("xmlns", "http://www.w3.org/2000/svg")
    cursor.setAttribute("width", "20")
    cursor.setAttribute("height", "20")
    cursor.setAttribute("stroke", "black")
    return `url('data:image/svg+xml,${encodeURI(cursor.outerHTML
        .replace("<symbol ", "<svg ")
        .replace("</symbol>", "</svg>")
        .replace("currentColor", "white"))}') ${hotspotX} ${hotspotY}, ${fallback}`
}

const arrowWithBadge = (badge: string, fallback: CssUtils.Cursor) => {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24">`
        + `<path d="M1 1 L1 15 L4.5 11.5 L7 17 L9.5 16 L7 10.5 L12 10.5 Z" fill="white" stroke="black" stroke-width="1"/>`
        + `<path d="${badge}" fill="white" stroke="black" stroke-width="1" stroke-linejoin="round"/></svg>`
    return `url('data:image/svg+xml,${encodeURIComponent(svg)}') 1 1, ${fallback}`
}

export const enum Cursor {
    Pencil, Scissors, ExpandWidth, LoopEnd, LoopStart, Speaker, Erase, PencilStep, MoveRegion, CopyRegion
}

export const installCursors = () => {
    CssUtils.registerCustomCursor(Cursor.Pencil, iconSymbolToCursor(IconSymbol.Pencil, 3, 16, "pointer"))
    CssUtils.registerCustomCursor(Cursor.PencilStep, iconSymbolToCursor(IconSymbol.PencilStep, 3, 16, "pointer"))
    CssUtils.registerCustomCursor(Cursor.ExpandWidth, iconSymbolToCursor(IconSymbol.ExpandWidth, 10, 10, "col-resize"))
    CssUtils.registerCustomCursor(Cursor.Scissors, iconSymbolToCursor(IconSymbol.Scissors, 10, 10, "auto"))
    CssUtils.registerCustomCursor(Cursor.LoopEnd, iconSymbolToCursor(IconSymbol.LoopEnd, 8, 8, "auto"))
    CssUtils.registerCustomCursor(Cursor.LoopStart, iconSymbolToCursor(IconSymbol.LoopStart, 12, 8, "auto"))
    CssUtils.registerCustomCursor(Cursor.Speaker, iconSymbolToCursor(IconSymbol.Speaker, 10, 10, "pointer"))
    CssUtils.registerCustomCursor(Cursor.Erase, iconSymbolToCursor(IconSymbol.Eraser, 10, 10, "auto"))
    CssUtils.registerCustomCursor(Cursor.MoveRegion, arrowWithBadge(
        "M12.5 12.5 L19.5 12.5 L22.5 15.5 L22.5 22.5 L12.5 22.5 Z M19.5 12.5 L19.5 15.5 L22.5 15.5", "move"))
    CssUtils.registerCustomCursor(Cursor.CopyRegion, arrowWithBadge(
        "M15.5 12.5 H19.5 V15.5 H22.5 V19.5 H19.5 V22.5 H15.5 V19.5 H12.5 V15.5 H15.5 Z", "copy"))
}