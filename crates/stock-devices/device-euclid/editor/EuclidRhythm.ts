import {Arrays, clamp, int} from "@opendaw/lib-std"

export namespace EuclidRhythm {
    export type Lane = {
        readonly steps: int
        readonly pulses: int
        readonly rotate: int
        readonly accents: int
        readonly accentRotate: int
        readonly bursts: int
        readonly burstRotate: int
    }
    export type Step = { readonly hit: boolean, readonly accent: boolean, readonly burst: boolean }

    // Bjorklund's algorithm, the rhythms of Toussaint's paper (5 of 8 is x.xx.xx.)
    const bjorklund = (steps: int, pulses: int): ReadonlyArray<boolean> => {
        if (pulses === 0) {return Arrays.create(() => false, steps)}
        const state: { groups: Array<Array<boolean>>, rests: Array<Array<boolean>> } = {
            groups: Arrays.create(() => [true], pulses), rests: Arrays.create(() => [false], steps - pulses)
        }
        while (state.rests.length > 1) {
            const {groups, rests} = state
            const count = Math.min(groups.length, rests.length)
            state.groups = groups.slice(0, count).map((group, index) => [...group, ...rests[index]])
            state.rests = groups.length > count ? groups.slice(count) : rests.slice(count)
        }
        return [...state.groups, ...state.rests].flat()
    }

    // `pulses` spread evenly over `steps`, the first on step 0 before `rotate` shifts them right
    export const spread = (steps: int, pulses: int, rotate: int): ReadonlyArray<boolean> => {
        const length = Math.max(1, steps)
        const even = bjorklund(length, clamp(pulses, 0, length))
        const offset = ((rotate % length) + length) % length
        return even.map((_, index) => even[(index - offset + length) % length])
    }

    // accents and bursts spread over the hits the way the hits spread over the steps
    export const steps = ({steps, pulses, rotate, accents, accentRotate, bursts, burstRotate}: Lane): ReadonlyArray<Step> => {
        const hits = spread(steps, pulses, rotate)
        const count = hits.filter(hit => hit).length
        const accented = spread(count, accents, accentRotate)
        const bursting = spread(count, bursts, burstRotate)
        const cursor = {index: 0}
        return hits.map(hit => {
            if (!hit) {return {hit, accent: false, burst: false}}
            const step = {hit, accent: count > 0 && accented[cursor.index], burst: count > 0 && bursting[cursor.index]}
            cursor.index++
            return step
        })
    }
}
