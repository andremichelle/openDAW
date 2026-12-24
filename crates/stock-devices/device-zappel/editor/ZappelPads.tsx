import css from "./ZappelPads.sass?inline"
import {int, isDefined, Optional} from "@opendaw/lib-std"
import {createElement} from "@opendaw/lib-jsx"
import {Events, Html} from "@opendaw/lib-dom"
import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {ZappelKeys} from "./ZappelKeys"
import type {ZappelMachine, ZappelTouch, ZappelView} from "./ZappelMachine"
import {ZappelPattern} from "./ZappelPattern"

const className = Html.adoptStyleSheet(css, "ZappelPads")

/** the buttons of the machine, every finger on its own */
export namespace ZappelPads {
    const {Steps} = ZappelPattern
    const LiftPixels = 14
    const SlackPixels = 8

    type StepFinger = {
        readonly slot: int, readonly added: boolean, readonly from: ZappelPattern.Step, readonly x: number, readonly y: number
        lift: int, readonly painted: Set<int>
    }
    type KeyFinger = { key: int, touch: ZappelTouch }

    const show = (pad: HTMLElement, {label, small, lit, dim, selected, color}: ZappelView): void => {
        const [name, note] = Array.from(pad.children)
        if (name.textContent !== label) {name.textContent = label}
        if (note.textContent !== (small ?? "")) {note.textContent = small ?? ""}
        pad.classList.toggle("lit", lit === true)
        pad.classList.toggle("dim", dim === true)
        pad.classList.toggle("selected", selected === true)
        pad.style.setProperty("--color", color ?? "#dfe3ea")
    }

    /** a button of the machine that does one thing */
    export const single = ({lifecycle}: PluginEditorContext, machine: ZappelMachine, view: () => ZappelView, press: () => void, release?: () => void): HTMLElement => {
        const element: HTMLElement = <div className="pad"><b/><small/></div>
        lifecycle.own(machine.changed.catchupAndSubscribe(() => show(element, view())))
        lifecycle.own(Events.subscribe(element, "pointerdown", (event: PointerEvent) => {
            if (event.button !== 0) {return}
            event.preventDefault()
            element.setPointerCapture(event.pointerId)
            press()
        }))
        if (isDefined(release)) {
            lifecycle.own(Events.subscribe(element, "pointerup", release))
            lifecycle.own(Events.subscribe(element, "pointercancel", release))
        }
        return element
    }

    export const steps = (context: PluginEditorContext, machine: ZappelMachine): HTMLElement => {
        const {lifecycle} = context
        const pads = Array.from({length: Steps}, (_, slot): HTMLElement =>
            <div className={Html.buildClassList("pad", slot % 4 === 0 && "beat")}><b/><small/></div>)
        const element: HTMLElement = <div className={`${className} steps`}>{pads}</div>
        const fingers = new Map<int, StepFinger>()
        const slotAt = ({clientX}: PointerEvent): int => {
            const {left, width} = element.getBoundingClientRect()
            return Math.max(0, Math.min(Steps - 1, Math.floor((clientX - left) / width * Steps)))
        }
        const end = ({pointerId}: PointerEvent) => {
            const finger = fingers.get(pointerId)
            fingers.delete(pointerId)
            if (isDefined(finger)) {machine.releaseStep(finger.slot, finger.painted.size > 0)}
        }
        lifecycle.ownAll(
            machine.changed.catchupAndSubscribe(() => {
                const playing = machine.playingStep()
                const stepping = ["play", "magic", "tricks"].includes(machine.mode.getValue())
                pads.forEach((pad, slot) => {
                    show(pad, machine.step(slot))
                    pad.classList.toggle("playing", stepping && slot === playing)
                })
            }),
            Events.subscribe(element, "pointerdown", (event: PointerEvent) => {
                if (event.button !== 0) {return}
                event.preventDefault()
                const slot = slotAt(event)
                if (machine.mode.getValue() !== "play") {return machine.tapStep(slot)}
                element.setPointerCapture(event.pointerId)
                const added = machine.holdStep(slot)
                const from = ZappelPattern.stepOf(context, machine.track.getValue(), slot)
                fingers.set(event.pointerId, {slot, added, from, x: event.clientX, y: event.clientY, lift: 0, painted: new Set()})
            }),
            Events.subscribe(element, "pointermove", (event: PointerEvent) => {
                const finger = fingers.get(event.pointerId)
                if (!isDefined(finger)) {return}
                const slot = slotAt(event)
                const lift = Math.trunc((finger.y - event.clientY) / LiftPixels)
                if (finger.painted.size === 0 && (finger.lift !== 0 || slot === finger.slot && Math.abs(event.clientX - finger.x) < SlackPixels * 3)) {
                    if (lift === finger.lift) {return}
                    machine.liftStep(finger.slot, finger.from, lift, finger.lift === 0)
                    finger.lift = lift
                    return
                }
                // the first one is painted as well, a fast stroke skips none
                const last = Array.from(finger.painted).pop() ?? finger.slot
                if (slot === last) {return}
                if (finger.painted.size === 0) {
                    machine.paintStep(finger.slot, finger.added, true)
                    finger.painted.add(finger.slot)
                }
                const direction = Math.sign(slot - last)
                for (let at = last + direction; at !== slot + direction; at += direction) {
                    machine.paintStep(at, finger.added, false)
                    finger.painted.delete(at)
                    finger.painted.add(at)
                }
            }),
            Events.subscribe(element, "pointerup", end),
            Events.subscribe(element, "pointercancel", end)
        )
        return element
    }

    export const keys = ({lifecycle}: PluginEditorContext, machine: ZappelMachine): HTMLElement => {
        const pads = Array.from({length: ZappelKeys.Count}, (_, key): HTMLElement => {
            const black = ZappelKeys.blackOf(key)
            const pad: HTMLElement = <div className={`pad ${black < 0 ? "white" : "black"}`}><b/><small/></div>
            if (black >= 0) {pad.style.setProperty("--at", String(ZappelKeys.BlackAfter[black] * 2 + 2))}
            return pad
        })
        const element: HTMLElement = <div className={`${className} keys`}>{pads}</div>
        const fingers = new Map<int, KeyFinger>()
        const keyAt = ({clientX, clientY}: PointerEvent): Optional<int> => {
            const {left, top, width, height} = element.getBoundingClientRect()
            return ZappelKeys.keyAt((clientX - left) / width, (clientY - top) / height)
        }
        const end = ({pointerId}: PointerEvent) => {
            const finger = fingers.get(pointerId)
            fingers.delete(pointerId)
            finger?.touch.end?.()
        }
        lifecycle.ownAll(
            machine.changed.catchupAndSubscribe(() => pads.forEach((pad, key) => show(pad, machine.key(key)))),
            Events.subscribe(element, "pointerdown", (event: PointerEvent) => {
                if (event.button !== 0) {return}
                event.preventDefault()
                const key = keyAt(event)
                if (!isDefined(key)) {return}
                element.setPointerCapture(event.pointerId)
                fingers.set(event.pointerId, {key, touch: machine.pressKey(key)})
            }),
            Events.subscribe(element, "pointermove", (event: PointerEvent) => {
                const finger = fingers.get(event.pointerId)
                const key = keyAt(event)
                if (!isDefined(finger) || !isDefined(key) || key === finger.key || finger.touch.slides !== true) {return}
                const {touch} = finger
                finger.key = key
                finger.touch = machine.pressKey(key)
                touch.end?.()
            }),
            Events.subscribe(element, "pointerup", end),
            Events.subscribe(element, "pointercancel", end),
            {terminate: () => fingers.forEach(({touch}) => touch.end?.())}
        )
        return element
    }
}
