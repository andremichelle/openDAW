import {describe, expect, it} from "vitest"
import {
    ConstantTempoMap,
    EventCollection,
    Interpolation,
    PPQN,
    TempoChangeGrid,
    ValueEvent
} from "@opendaw/lib-dsp"
import {bpm, ppqn, seconds} from "@opendaw/lib-dsp"
import {Option, quantizeCeil, quantizeFloor, Terminable} from "@opendaw/lib-std"
import {TempoGridCursor, VaryingTempoMap} from "./VaryingTempoMap"
import {TimelineBoxAdapter} from "./timeline/TimelineBoxAdapter"

describe("intervalToSeconds across ppqn=0", () => {
    const barPpqn = 4 * PPQN.Quarter
    const bpm = 120

    it("returns full span for negative fromPPQN", () => {
        const tempoMap = new ConstantTempoMap({
            getValue: () => bpm,
            subscribe: () => ({terminate: () => {}})
        } as any)
        const elapsed = tempoMap.intervalToSeconds(-6 * barPpqn, 0)
        expect(elapsed).toBeCloseTo(PPQN.pulsesToSeconds(6 * barPpqn, bpm))
    })

    it("returns full span for interval straddling zero", () => {
        const tempoMap = new ConstantTempoMap({
            getValue: () => bpm,
            subscribe: () => ({terminate: () => {}})
        } as any)
        const elapsed = tempoMap.intervalToSeconds(-1 * barPpqn, 5 * barPpqn)
        expect(elapsed).toBeCloseTo(PPQN.pulsesToSeconds(6 * barPpqn, bpm))
    })
})

describe("VaryingTempoMap grid helpers", () => {
    const makeEvent = (position: ppqn, index: number, value: number, interpolation: Interpolation): ValueEvent =>
        ({type: "value-event", position, index, value, interpolation})

    const makeCollection = (events: ReadonlyArray<ValueEvent>): EventCollection<ValueEvent> => {
        const collection = EventCollection.create(ValueEvent.Comparator)
        events.forEach(event => collection.add(event))
        return collection
    }

    const naiveIntegrate = (collection: EventCollection<ValueEvent>,
                            fromPPQN: ppqn,
                            toPPQN: ppqn,
                            storageBpm: bpm): seconds => {
        let acc: seconds = 0.0
        let current: ppqn = fromPPQN
        while (current < toPPQN) {
            const currentBpm = ValueEvent.valueAt(collection, quantizeFloor(current, TempoChangeGrid), storageBpm)
            const nextGrid = quantizeCeil(current, TempoChangeGrid)
            const segmentEnd = nextGrid <= current ? nextGrid + TempoChangeGrid : nextGrid
            const actualEnd = Math.min(segmentEnd, toPPQN)
            acc += PPQN.pulsesToSeconds(actualEnd - current, currentBpm)
            current = actualEnd
        }
        return acc
    }

    const naiveAdvance = (collection: EventCollection<ValueEvent>,
                          fromPPQN: ppqn,
                          fromSeconds: seconds,
                          targetSeconds: seconds,
                          storageBpm: bpm): ppqn => {
        let accumulatedSeconds: seconds = fromSeconds
        let accumulatedPPQN: ppqn = fromPPQN
        while (accumulatedSeconds < targetSeconds) {
            const currentBpm = ValueEvent.valueAt(collection, quantizeFloor(accumulatedPPQN, TempoChangeGrid), storageBpm)
            const nextGrid = quantizeCeil(accumulatedPPQN, TempoChangeGrid)
            const segmentEnd = nextGrid <= accumulatedPPQN ? nextGrid + TempoChangeGrid : nextGrid
            const segmentPPQN = segmentEnd - accumulatedPPQN
            const segmentSeconds = PPQN.pulsesToSeconds(segmentPPQN, currentBpm)
            if (accumulatedSeconds + segmentSeconds >= targetSeconds) {
                accumulatedPPQN += PPQN.secondsToPulses(targetSeconds - accumulatedSeconds, currentBpm)
                break
            }
            accumulatedSeconds += segmentSeconds
            accumulatedPPQN = segmentEnd
        }
        return accumulatedPPQN
    }

    const storageBpm: bpm = 120
    const cursor = new TempoGridCursor()

    it("matches naive reference for constant tempo (none, two equal events)", () => {
        const events = [
            makeEvent(0, 0, 140, Interpolation.None),
            makeEvent(PPQN.Bar * 8, 0, 140, Interpolation.None)
        ]
        const collection = makeCollection(events)
        for (let to = 0; to <= PPQN.Bar * 8; to += PPQN.Quarter) {
            expect(cursor.integrate(events,0, to, storageBpm))
                .toBeCloseTo(naiveIntegrate(collection, 0, to, storageBpm), 9)
        }
    })

    it("matches naive reference for a linear segment", () => {
        const events = [
            makeEvent(0, 0, 90, Interpolation.Linear),
            makeEvent(PPQN.Bar * 6, 0, 180, Interpolation.None)
        ]
        const collection = makeCollection(events)
        const pairs: ReadonlyArray<[ppqn, ppqn]> = [
            [0, PPQN.Bar * 6], [PPQN.Quarter, PPQN.Bar * 3], [13, PPQN.Bar * 6 - 27],
            [0, 37], [PPQN.Bar * 2 + 5, PPQN.Bar * 5 + 91]
        ]
        for (const [from, to] of pairs) {
            expect(cursor.integrate(events,from, to, storageBpm))
                .toBeCloseTo(naiveIntegrate(collection, from, to, storageBpm), 9)
        }
    })

    it("matches naive reference for a single curve segment", () => {
        for (const slope of [0.2, 0.8]) {
            const events = [
                makeEvent(0, 0, 100, Interpolation.Curve(slope)),
                makeEvent(PPQN.Bar * 5, 0, 160, Interpolation.None)
            ]
            const collection = makeCollection(events)
            const pairs: ReadonlyArray<[ppqn, ppqn]> = [
                [0, PPQN.Bar * 5], [0, 41], [PPQN.Quarter * 3, PPQN.Bar * 4],
                [17, PPQN.Bar * 5 - 3], [PPQN.Bar + 60, PPQN.Bar * 3 + 7]
            ]
            for (const [from, to] of pairs) {
                expect(cursor.integrate(events,from, to, storageBpm))
                    .toBeCloseTo(naiveIntegrate(collection, from, to, storageBpm), 9)
            }
        }
    })

    // Live errors 1415 to 1423: a curve between two equal tempos stepped NaN bpm, so a seconds duration stored NaN
    it("treats a curve between equal tempos as constant", () => {
        for (const slope of [0.2, 0.5, 0.8]) {
            const events = [
                makeEvent(0, 0, 225, Interpolation.Curve(slope)),
                makeEvent(PPQN.Bar * 8, 0, 225, Interpolation.None)
            ]
            const pairs: ReadonlyArray<[ppqn, ppqn]> = [
                [0, PPQN.Bar * 8], [9600, 48000], [32640, 48000], [17, PPQN.Bar * 3 + 5], [0, PPQN.Bar * 12]
            ]
            for (const [from, to] of pairs) {
                const seconds = cursor.integrate(events, from, to, storageBpm)
                expect(seconds).toBeCloseTo(PPQN.pulsesToSeconds(to - from, 225), 9)
                expect(cursor.advance(events, from, 0, seconds, storageBpm)).toBeCloseTo(to, 6)
            }
        }
    })

    const buildLongFixture = (): ReadonlyArray<ValueEvent> => {
        const events: Array<ValueEvent> = []
        let position: ppqn = 0
        for (let i = 0; i < 100; i++) {
            const value: bpm = 60 + ((i * 37) % 140)
            const kind = i % 3
            const interpolation = kind === 0
                ? Interpolation.None
                : kind === 1
                    ? Interpolation.Linear
                    : Interpolation.Curve(0.1 + ((i * 0.13) % 0.8))
            events.push(makeEvent(position, 0, value, interpolation))
            position += PPQN.Quarter + ((i * 113) % (PPQN.Bar * 2))
        }
        return events
    }

    it("matches naive reference for a 100-event mixed fixture", () => {
        const events = buildLongFixture()
        const collection = makeCollection(events)
        const last = events[events.length - 1].position
        const pairs: ReadonlyArray<[ppqn, ppqn]> = [
            [0, last],
            [events[10].position + 3, events[10].position + 50],
            [events[20].position, events[40].position],
            [events[5].position + 17, events[60].position - 41],
            [0, events[0].position - 1],
            [13, events[3].position + 9],
            [events[98].position - 11, last + PPQN.Bar * 3],
            [last - 7, last + PPQN.Quarter],
            [events[33].position + 1, events[33].position + 79],
            [events[50].position + PPQN.Quarter + 5, events[77].position + 200]
        ]
        for (const [from, to] of pairs) {
            expect(cursor.integrate(events,from, to, storageBpm))
                .toBeCloseTo(naiveIntegrate(collection, from, to, storageBpm), 9)
        }
    })

    it("integrate is additive across arbitrary split points", () => {
        const events = buildLongFixture()
        const last = events[events.length - 1].position
        const splits: ReadonlyArray<[ppqn, ppqn, ppqn]> = [
            [0, events[10].position + 13, last],
            [events[5].position + 7, events[30].position, events[70].position - 19],
            [13, 4001, 95271],
            [events[40].position, events[40].position + 40, events[41].position + 5],
            [last - 200, last + 37, last + PPQN.Bar * 2]
        ]
        for (const [a, b, c] of splits) {
            const whole = cursor.integrate(events, a, c, storageBpm)
            const part1 = cursor.integrate(events, a, b, storageBpm)
            const part2 = cursor.integrate(events, b, c, storageBpm)
            expect(part1 + part2).toBeCloseTo(whole, 9)
        }
    })

    it("advanceTempoGrid matches naive reference for the 100-event fixture", () => {
        const events = buildLongFixture()
        const collection = makeCollection(events)
        const last = events[events.length - 1].position
        for (let ppqn = 0; ppqn <= last; ppqn += PPQN.Bar) {
            const targetSeconds = cursor.integrate(events,0, ppqn, storageBpm)
            expect(cursor.advance(events,0, 0, targetSeconds, storageBpm))
                .toBeCloseTo(naiveAdvance(collection, 0, 0, targetSeconds, storageBpm), 6)
        }
    })

    it("round-trips ppqn -> seconds -> ppqn for the 100-event fixture", () => {
        const events = buildLongFixture()
        const last = events[events.length - 1].position
        for (let ppqn = 0; ppqn <= last; ppqn += PPQN.Bar * 3 + 17) {
            const targetSeconds = cursor.integrate(events,0, ppqn, storageBpm)
            expect(cursor.advance(events,0, 0, targetSeconds, storageBpm)).toBeCloseTo(ppqn, 4)
        }
    })
})

// Live error 1269: a take recorded in the count-in starts at a negative position. Its seconds duration read as
// ppqn lost the part before zero, a duration edit wrote that back, and the region read as duration(0).
describe("VaryingTempoMap before ppqn=0", () => {
    const createTempoMap = (tempo: bpm) => new VaryingTempoMap({
        box: {bpm: {getValue: () => tempo, subscribe: () => Terminable.Empty}},
        catchupAndSubscribeTempoAutomation: () => Terminable.Empty,
        tempoTrackEvents: Option.None
    } as unknown as TimelineBoxAdapter)

    it("converts an interval that starts before zero back to the same span", () => {
        const tempoMap = createTempoMap(120)
        const startSeconds = tempoMap.ppqnToSeconds(-3600)
        expect(tempoMap.intervalToPPQN(startSeconds, startSeconds + 3.71)).toBeCloseTo(PPQN.secondsToPulses(3.71, 120))
        expect(tempoMap.intervalToPPQN(startSeconds, startSeconds + 1.0)).toBeCloseTo(PPQN.secondsToPulses(1.0, 120))
    })

    it("round-trips a seconds duration at a negative position", () => {
        const tempoMap = createTempoMap(97)
        for (const position of [-3600, -960, -1]) {
            for (const duration of [100, 3600, 7123]) {
                const seconds = tempoMap.intervalToSeconds(position, position + duration)
                const startSeconds = tempoMap.ppqnToSeconds(position)
                expect(tempoMap.intervalToPPQN(startSeconds, startSeconds + seconds)).toBeCloseTo(duration, 6)
            }
        }
    })
})
