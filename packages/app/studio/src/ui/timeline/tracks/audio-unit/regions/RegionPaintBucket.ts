import {RegionStyleOptions} from "@opendaw/studio-core"
import {Colors} from "@opendaw/studio-enums"

export interface RegionPaintBucket {
    labelColor: string
    labelBackground: string
    contentColor: string
    contentBackground: string
    loopStrokeColor: string
    handleColor: string
    fadeColor: string
    outlineColor: string
}

export namespace RegionPaintBucket {
    export type Style = typeof RegionStyleOptions[number]

    export const create = ({hue, mute}: {
        hue: number,
        mute: boolean
    }, selected: boolean, forceMute: boolean, style: Style = "classic"): RegionPaintBucket => {
        const saturationFactor = mute || forceMute ? 0.05 : 1.0
        const fullSat = 100 * saturationFactor
        const normSat = 75 * saturationFactor
        const lessSat = 60 * saturationFactor
        const labelColor = selected ? `hsl(${hue}, ${normSat}%, 10%)` : `hsl(${hue}, ${normSat}%, 8%)`
        const labelBackground = selected ? `hsl(${hue}, ${fullSat}%, 68%)` : `hsla(${hue}, ${normSat}%, 60%, 0.72)`
        const contentColor = `hsl(${hue}, ${normSat}%, ${selected ? 72 : 62}%)`
        const contentBackground = selected ? `hsla(${hue}, ${normSat}%, 60%, 0.30)` : `hsla(${hue}, ${normSat}%, 60%, 0.16)`
        const loopStrokeColor = `hsl(${hue}, ${normSat}%, 58%)`
        const handleColor = `hsl(${hue}, ${normSat}%, 70%)`
        if (style === "modern") {
            const muted = mute || forceMute
            const body = Colors.panelBackground.lerp(Colors.panelBackgroundBright, muted ? 0.3 : 0.75).toString()
            return {
                labelColor: `hsl(${hue}, ${normSat}%, ${muted ? 45 : 68}%)`, labelBackground: body, contentColor,
                contentBackground: body, loopStrokeColor: `hsla(${hue}, ${normSat}%, 58%, 0.5)`, handleColor,
                fadeColor: `hsla(${hue}, ${lessSat}%, 60%, 0.28)`, outlineColor: `hsl(${hue}, ${20 * saturationFactor}%, 62%)`
            }
        }
        return {
            labelColor, labelBackground, contentColor, contentBackground, loopStrokeColor, handleColor,
            fadeColor: labelBackground, outlineColor: labelBackground
        }
    }
}