import type {StagePoint} from "./DroneStage"

/** a rectangle on a stage */
export type StageBox = { readonly x: number, readonly y: number, readonly width: number, readonly height: number }

/** pads and headlines on the picture of a drone */
export namespace DronePads {
    export type Look = { readonly rest: string, readonly lit: string, readonly text: string, readonly litText: string }

    export const Head = 40

    export const contains = ({x, y, width, height}: StageBox, point: StagePoint): boolean =>
        point.x >= x && point.x <= x + width && point.y >= y && point.y <= y + height

    /** splits a box into rows of the same height */
    export const rows = ({x, y, width, height}: StageBox, count: number, gap: number): ReadonlyArray<StageBox> => {
        const row = (height - gap * (count - 1)) / count
        return Array.from({length: count}, (_, index) => ({x, y: y + index * (row + gap), width, height: row}))
    }

    export const headline = (context: CanvasRenderingContext2D, text: string, x: number, y: number = 0): void => {
        context.fillStyle = "#c9d3ee"
        context.font = "19px sans-serif"
        context.textAlign = "left"
        context.textBaseline = "middle"
        context.fillText(text, x + 2, y + Head / 2 - 2)
    }

    export const paint = (context: CanvasRenderingContext2D, {x, y, width, height}: StageBox, look: Look, lit: boolean, name: string, hint: string = ""): void => {
        context.fillStyle = lit ? look.lit : look.rest
        context.beginPath()
        context.roundRect(x, y, width, height, 14)
        context.fill()
        context.fillStyle = lit ? look.litText : look.text
        context.textAlign = "center"
        context.textBaseline = "middle"
        context.font = "bold 22px sans-serif"
        const middle = y + height / 2
        context.fillText(name, x + width / 2, hint === "" ? middle : middle - 9)
        if (hint === "") {return}
        context.globalAlpha = 0.8
        context.font = "17px sans-serif"
        context.fillText(hint, x + width / 2, middle + 13)
        context.globalAlpha = 1
    }
}
