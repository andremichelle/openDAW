import {clamp, isDefined, Option, Optional, Procedure, Provider} from "@opendaw/lib-std"
import type {PluginEditorContext} from "@opendaw/studio-adapters"

// Plain box fields shown like parameter labels: parsing typed text and the drag gesture that changes them
export namespace SamplerValueLabel {
    export type Printed = readonly [value: string, unit: string]

    // the first number in a text, whatever unit follows it
    export const numberIn = (text: string): Optional<number> => {
        const match = /-?\d+(?:[.,]\d+)?/.exec(text)
        return isDefined(match) ? parseFloat(match[0].replace(",", ".")) : undefined
    }

    export type Subject = {
        readonly element: HTMLElement
        readonly min: number
        readonly max: number
        readonly step: number
        readonly get: Provider<number>
        readonly set: Procedure<number>
    }
    export interface Gesture {
        begin(subject: Subject, event: PointerEvent): void
        move(event: PointerEvent): void
        // returns the subject that was pressed without being dragged, a click
        end(commit: boolean): Option<Subject>
    }

    const PixelsPerStep = 2
    const DeadZone = 3

    export const gesture = ({edit, mark, revert}: Pick<PluginEditorContext, "edit" | "mark" | "revert">): Gesture => {
        const state: {
            active: Optional<{ readonly subject: Subject, y: number, readonly value: number, moved: boolean }>
        } = {active: undefined}
        return {
            begin: (subject, event) => {
                subject.element.classList.add("modifying")
                state.active = {subject, y: event.clientY, value: subject.get(), moved: false}
            },
            move: event => {
                const active = state.active
                if (!isDefined(active)) {return}
                const {subject, value} = active
                if (!active.moved) {
                    const slipped = active.y - event.clientY
                    if (Math.abs(slipped) < DeadZone) {return}
                    active.y -= Math.sign(slipped) * DeadZone
                    active.moved = true
                }
                const steps = Math.round((active.y - event.clientY) / PixelsPerStep)
                const next = clamp(value + steps * subject.step, subject.min, subject.max)
                if (next === subject.get()) {return}
                edit(() => subject.set(next), false)
            },
            end: commit => {
                const active = state.active
                if (!isDefined(active)) {return Option.None}
                const {subject, moved} = active
                state.active = undefined
                subject.element.classList.remove("modifying")
                if (!moved) {return commit ? Option.wrap(subject) : Option.None}
                if (commit) {mark()} else {revert()}
                return Option.None
            }
        }
    }
}
