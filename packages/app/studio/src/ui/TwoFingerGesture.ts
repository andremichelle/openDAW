import {Nullable} from "@opendaw/lib-std"

export type Finger = { readonly x: number, readonly y: number }

export type TwoFingerStep =
    | { readonly type: "pan", readonly x: number, readonly y: number, readonly deltaX: number, readonly deltaY: number }
    | { readonly type: "zoom", readonly x: number, readonly y: number, readonly scale: number }

// Decides once per gesture whether two fingers pan or zoom, then reports every move relative to the previous one.
export class TwoFingerGesture {
    static readonly Slop = 5.0
    static readonly AnchoredSlop = 24.0
    static readonly MinDistance = 24.0

    readonly #first: Finger
    readonly #second: Finger

    #mode: "undecided" | "pan" | "zoom" = "undecided"
    #x: number
    #y: number
    #distance: number

    constructor(first: Finger, second: Finger) {
        this.#first = {x: first.x, y: first.y}
        this.#second = {x: second.x, y: second.y}
        this.#x = (first.x + second.x) * 0.5
        this.#y = (first.y + second.y) * 0.5
        this.#distance = TwoFingerGesture.#distanceOf(first, second)
    }

    move(first: Finger, second: Finger): Nullable<TwoFingerStep> {
        if (this.#mode === "undecided") {this.#mode = this.#decide(first, second)}
        if (this.#mode === "undecided") {return null}
        const x = (first.x + second.x) * 0.5
        const y = (first.y + second.y) * 0.5
        const distance = TwoFingerGesture.#distanceOf(first, second)
        const step: TwoFingerStep = this.#mode === "zoom"
            ? {type: "zoom", x, y, scale: this.#distance / distance - 1.0}
            : {type: "pan", x, y, deltaX: this.#x - x, deltaY: this.#y - y}
        this.#x = x
        this.#y = y
        this.#distance = distance
        return step
    }

    // The browser reports one finger at a time, so a single moved finger says nothing yet about the other
    #decide(first: Finger, second: Finger): "undecided" | "pan" | "zoom" {
        const firstX = first.x - this.#first.x
        const firstY = first.y - this.#first.y
        const secondX = second.x - this.#second.x
        const secondY = second.y - this.#second.y
        const firstTravel = Math.hypot(firstX, firstY)
        const secondTravel = Math.hypot(secondX, secondY)
        if (Math.min(firstTravel, secondTravel) >= TwoFingerGesture.Slop) {
            return firstX * secondX + firstY * secondY > 0.0 ? "pan" : "zoom"
        }
        return Math.max(firstTravel, secondTravel) >= TwoFingerGesture.AnchoredSlop ? "zoom" : "undecided"
    }

    static #distanceOf(first: Finger, second: Finger): number {
        return Math.max(this.MinDistance, Math.hypot(second.x - first.x, second.y - first.y))
    }
}
