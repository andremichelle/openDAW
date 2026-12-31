// Spielwerk's stateful note-transform orchestration (mirrors the TS `SpielwerkDeviceProcessor.processNotes`),
// run JS-side by the script bridge. It reads the upstream input `EventRecord`s the device pulled (note-on /
// note-off), FORWARDS them verbatim unless the script declared `// @no-pass`, builds the `UserEvent` stream,
// runs the user generator `*process(block, events)`, validates each yielded note, schedules future-block notes,
// and correlates note-on -> note-off via a retainer so it can emit the stops. Forwarded notes are NOT retained:
// their note-off arrives from upstream. The persistent state (retainer + scheduler) lives in `SpielwerkRuntime`
// across blocks.
//
// EventRecord (abi, 40 bytes, little-endian): position f64@0, offset u32@8, kind u32@12, id u32@16,
// pitch u32@20, velocity f32@24, cent f32@28, duration f64@32. kind: 0 = note-on, 1 = note-off. `duration` is
// the note's pulse length, carried on the note-on so the user script's `event.duration` is exact.

const RECORD_SIZE = 40
const KIND_NOTE_ON = 0
const KIND_NOTE_OFF = 1
const MAX_NOTES_PER_BLOCK = 128
const MAX_SCHEDULED_NOTES = 128
// Forwarded input records keep their UPSTREAM ids, so the ids this device MINTS must live in a disjoint range:
// the consumer matches a note-off to its voice by id, and a collision would stop the wrong note.
const GENERATED_ID_BASE = 0x4000_0000
const GENERATED_ID_MASK = 0x3fff_ffff
const FLAG_TRANSPORTING = 1 // mirrors abi `BlockFlags::TRANSPORTING`
const FLAG_DISCONTINUOUS = 1 << 1 // mirrors abi `BlockFlags::DISCONTINUOUS`: a loop wrap or a seek

type ScheduledNote = {position: number, duration: number, pitch: number, velocity: number, cent: number}
type HeldNote = {id: number, pitch: number}
type RetainedNote = {id: number, position: number, duration: number, pitch: number, velocity: number, cent: number}

let nextOutputId = 1

// One Spielwerk instance's cross-block state.
export class SpielwerkRuntime {
    readonly retained: RetainedNote[] = []   // emitted notes awaiting their note-off (position + duration reached)
    readonly scheduled: ScheduledNote[] = [] // notes the script placed in a future block
    readonly sourceToOutput = new Map<number, Set<number>>() // upstream note-on id -> emitted output ids it spawned
    readonly forwarded = new Map<number, number>() // held upstream note id -> pitch, passed on verbatim
    ending: ReadonlyArray<HeldNote> = [] // notes of a stopped script, awaiting their note-off
    transporting: boolean = false

    held(): ReadonlyArray<HeldNote> {return [...this.ending, ...this.retained]}

    // the script stopped running: `held` are the notes the instrument still plays
    abandon(held: ReadonlyArray<HeldNote>): void {
        this.reset()
        this.ending = held
    }

    trackForwarded(memory: ArrayBufferLike, inPtr: number, inCount: number): void {
        const input = new DataView(memory, inPtr, inCount * RECORD_SIZE)
        for (let i = 0; i < inCount; i++) {
            const base = i * RECORD_SIZE
            const id = input.getUint32(base + 16, true)
            if (input.getUint32(base + 12, true) === KIND_NOTE_ON) {
                this.forwarded.set(id, input.getUint32(base + 20, true))
            } else {
                this.forwarded.delete(id)
            }
        }
    }

    // a `@no-pass` script took over: the upstream note-offs no longer come through
    endForwarded(): void {
        if (this.forwarded.size === 0) {return}
        this.ending = [...this.ending, ...Array.from(this.forwarded, ([id, pitch]) => ({id, pitch}))]
        this.forwarded.clear()
    }

    reset(): void {
        this.retained.length = 0
        this.scheduled.length = 0
        this.sourceToOutput.clear()
    }
}

const writeRecord = (view: DataView, slot: number, kind: number, position: number, id: number, pitch: number, velocity: number, cent: number, duration: number): void => {
    const base = slot * RECORD_SIZE
    view.setFloat64(base + 0, position, true)
    view.setUint32(base + 8, 0, true) // offset: a midi-fx leaves it for the consumer to resolve from `position`
    view.setUint32(base + 12, kind, true)
    view.setUint32(base + 16, id, true)
    view.setUint32(base + 20, pitch, true)
    view.setFloat32(base + 24, velocity, true)
    view.setFloat32(base + 28, cent, true)
    view.setFloat64(base + 32, duration, true)
}

// Forward the pulled input records UNCHANGED (id, position, duration, pitch, velocity, cent). Used both as the
// pass-through prologue of a run and as the fallback when there is no live Processor to run at all.
const copyEvents = (memory: ArrayBufferLike, inPtr: number, inCount: number,
                           outPtr: number, outMax: number): number => {
    const count = Math.min(inCount, outMax)
    new Uint8Array(memory, outPtr, count * RECORD_SIZE).set(new Uint8Array(memory, inPtr, count * RECORD_SIZE))
    return count
}

const validateNote = (note: any, from: number): string | null => {
    if (note === undefined || note === null) {return "process yielded undefined"}
    if (typeof note.pitch !== "number" || note.pitch !== note.pitch) {return `Invalid pitch: ${note.pitch}`}
    if (note.pitch < 0 || note.pitch > 127) {return `Pitch out of range: ${note.pitch} (must be 0-127)`}
    if (typeof note.velocity !== "number" || note.velocity !== note.velocity) {return `Invalid velocity: ${note.velocity}`}
    if (note.velocity < 0 || note.velocity > 1) {return `Velocity out of range: ${note.velocity} (must be 0-1)`}
    if (typeof note.duration !== "number" || note.duration !== note.duration) {return `Invalid duration: ${note.duration}`}
    if (note.duration <= 0) {return `Duration must be positive: ${note.duration}`}
    if (typeof note.position !== "number" || note.position !== note.position) {return `Invalid position: ${note.position}`}
    if (note.position < from) {return `Position ${note.position} is in the past (block starts at ${from})`}
    return null
}

// What does not fit into the output waits for the next call. Returns the new output count.
const writeEnding = (runtime: SpielwerkRuntime, out: DataView, outCount: number, outMax: number, position: number): number => {
    if (runtime.ending.length === 0) {return outCount}
    const count = Math.min(runtime.ending.length, outMax - outCount)
    for (let i = 0; i < count; i++) {
        const {id, pitch} = runtime.ending[i]
        writeRecord(out, outCount + i, KIND_NOTE_OFF, position, id, pitch, 0, 0, 0)
    }
    runtime.ending = runtime.ending.slice(count)
    return outCount + count
}

// No script runs (never loaded, or stopped by an error): forward the input and end what the script left sounding.
export const forwardSpielwerk = (runtime: SpielwerkRuntime, memory: ArrayBufferLike, inPtr: number, inCount: number,
                                 outPtr: number, outMax: number, from: number, pass: boolean): number =>
    writeEnding(runtime, new DataView(memory, outPtr, outMax * RECORD_SIZE),
        pass ? copyEvents(memory, inPtr, inCount, outPtr, outMax) : 0, outMax, from)

type Emit = (kind: number, position: number, id: number, pitch: number, velocity: number, cent: number, duration: number) => void

const releaseHeld = (runtime: SpielwerkRuntime, position: number, emit: Emit): void => {
    for (const note of runtime.retained) {emit(KIND_NOTE_OFF, position, note.id, note.pitch, 0, 0, 0)}
    runtime.reset()
}

// The device was disabled or removed: end every note the script started, writing the note-offs, returning the count.
export const releaseSpielwerk = (runtime: SpielwerkRuntime, memory: ArrayBufferLike,
                                 outPtr: number, outMax: number, position: number): number => {
    const out = new DataView(memory, outPtr, outMax * RECORD_SIZE)
    let outCount = writeEnding(runtime, out, 0, outMax, position)
    runtime.forwarded.clear()
    releaseHeld(runtime, position, (kind, at, id, pitch, velocity, cent, duration) => {
        if (outCount < outMax) {writeRecord(out, outCount++, kind, at, id, pitch, velocity, cent, duration)}
    })
    return outCount
}

// Run one pulled range through the user generator + tracking, writing output records, returning the count.
// Throws on a script error / validation failure / flood (the bridge catches it and silences).
export const runSpielwerk = (runtime: SpielwerkRuntime, proc: any, memory: ArrayBufferLike,
                             inPtr: number, inCount: number, outPtr: number, outMax: number,
                             from: number, to: number, bpm: number, flags: number, s0: number, s1: number,
                             pass: boolean): number => {
    const input = new DataView(memory, inPtr, inCount * RECORD_SIZE)
    const out = new DataView(memory, outPtr, outMax * RECORD_SIZE)
    // Pass-through prologue: the input goes out verbatim (the output is still empty, so one bulk copy), and the
    // generator's yields are ADDED on top. `@no-pass` scripts skip this and own the output alone.
    let outCount = writeEnding(runtime, out, pass ? copyEvents(memory, inPtr, inCount, outPtr, outMax) : 0, outMax, from)
    const emit = (kind: number, position: number, id: number, pitch: number, velocity: number, cent: number, duration: number): void => {
        if (outCount >= outMax) {throw new Error(`Note flood: exceeded ${outMax} output notes per range`)}
        writeRecord(out, outCount++, kind, position, id, pitch, velocity, cent, duration)
    }

    // A transport JUMP (loop wrap / seek) releases EVERYTHING held, at `from` — the contract the engine's own
    // note source honours (`NoteSequencer::process_notes`). Without it a note whose span reaches past the loop
    // end never sees its end position again and the downstream instrument holds that voice forever.
    // a stopped transport counts its own positions, so held note ends would never come due (#573)
    const transporting = (flags & FLAG_TRANSPORTING) !== 0
    const stopped = runtime.transporting && !transporting
    runtime.transporting = transporting
    if ((flags & FLAG_DISCONTINUOUS) !== 0 || stopped) {
        releaseHeld(runtime, from, emit)
        proc.reset?.()
    }

    // Release retained notes whose span completed within this range, emitting their note-off.
    for (let i = runtime.retained.length - 1; i >= 0; i--) {
        const note = runtime.retained[i]
        const end = note.position + note.duration
        if (end < to) {
            runtime.retained.splice(i, 1)
            emit(KIND_NOTE_OFF, end, note.id, note.pitch, 0, 0, 0)
        }
    }

    // Build the upstream UserEvent stream; a note-off cancels the outputs its source note-on spawned.
    const events: any[] = []
    for (let i = 0; i < inCount; i++) {
        const base = i * RECORD_SIZE
        const kind = input.getUint32(base + 12, true)
        const id = input.getUint32(base + 16, true)
        const position = input.getFloat64(base + 0, true)
        const pitch = input.getUint32(base + 20, true)
        if (kind === KIND_NOTE_ON) {
            events.push({gate: true, id, position, duration: input.getFloat64(base + 32, true), pitch, velocity: input.getFloat32(base + 24, true), cent: input.getFloat32(base + 28, true)})
        } else if (kind === KIND_NOTE_OFF) {
            const outputs = runtime.sourceToOutput.get(id)
            if (outputs !== undefined) {
                for (const outputId of outputs) {
                    const index = runtime.retained.findIndex(note => note.id === outputId)
                    if (index >= 0) {
                        const note = runtime.retained.splice(index, 1)[0]
                        emit(KIND_NOTE_OFF, position, note.id, note.pitch, 0, 0, 0)
                    }
                }
                runtime.sourceToOutput.delete(id)
            }
            events.push({gate: false, id, position, pitch})
        }
    }

    // Replay any scheduled notes that fall in this range.
    for (let i = runtime.scheduled.length - 1; i >= 0; i--) {
        const note = runtime.scheduled[i]
        if (note.position >= from && note.position < to) {
            runtime.scheduled.splice(i, 1)
            emit(KIND_NOTE_ON, note.position, retain(runtime, note), note.pitch, note.velocity, note.cent, note.duration)
        }
    }

    // Run the user generator, tracking the current source note-on id (so emitted notes correlate for note-off).
    let currentSourceId = -1
    const tracked: Iterable<any> = {
        [Symbol.iterator](): Iterator<any> {
            let index = 0
            return {
                next(): IteratorResult<any> {
                    if (index >= events.length) {currentSourceId = -1; return {done: true, value: undefined}}
                    const value = events[index++]
                    if (value.gate) {currentSourceId = value.id}
                    return {done: false, value}
                }
            }
        }
    }
    const block = {from, to, bpm, s0, s1, flags}
    let noteCount = 0
    for (const yielded of proc.process(block, tracked)) {
        if (++noteCount > MAX_NOTES_PER_BLOCK) {throw new Error(`Note flood: exceeded ${MAX_NOTES_PER_BLOCK} notes per block`)}
        const error = validateNote(yielded, from)
        if (error !== null) {throw new Error(error)}
        const note: ScheduledNote = {position: yielded.position, duration: yielded.duration, pitch: yielded.pitch, velocity: yielded.velocity, cent: yielded.cent ?? 0}
        if (note.position >= to) {
            if (runtime.scheduled.length >= MAX_SCHEDULED_NOTES) {throw new Error(`Scheduler full: exceeded ${MAX_SCHEDULED_NOTES} scheduled notes`)}
            runtime.scheduled.push(note)
        } else {
            const id = retain(runtime, note)
            if (currentSourceId >= 0) {
                let set = runtime.sourceToOutput.get(currentSourceId)
                if (set === undefined) {set = new Set(); runtime.sourceToOutput.set(currentSourceId, set)}
                set.add(id)
            }
            emit(KIND_NOTE_ON, note.position, id, note.pitch, note.velocity, note.cent, note.duration)
        }
    }
    return outCount
}

const retain = (runtime: SpielwerkRuntime, note: ScheduledNote): number => {
    const id = GENERATED_ID_BASE + (nextOutputId++ & GENERATED_ID_MASK)
    runtime.retained.push({id, position: note.position, duration: note.duration, pitch: note.pitch, velocity: note.velocity, cent: note.cent})
    return id
}
