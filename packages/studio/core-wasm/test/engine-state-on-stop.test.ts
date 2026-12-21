// #645: a sleeping processor skips render and only sends the EngineState bytes, so a stop or pause must write
// them itself. Before, isPlaying stayed true until the next render, which a sleeping engine never ran.
import {describe, expect, it} from "vitest"
import {ProjectSkeleton} from "@opendaw/studio-adapters"
import {loadFullEngine} from "./helpers/load-full-engine"
import {connectSyncToEngine} from "./helpers/connect-sync"

const isPlaying = (engine: {engine_state_ptr(): number, engine_state_len(): number}, memory: WebAssembly.Memory): boolean =>
    new DataView(memory.buffer, engine.engine_state_ptr(), engine.engine_state_len()).getUint8(16) === 1

describe("engine state on a transport stop", () => {
    for (const command of ["pause", "stop", "stop_faded"] as const) {
        it(`${command} reports a stopped transport without another render`, async () => {
            const {boxGraph: source} = ProjectSkeleton.empty({createOutputMaximizer: false, createDefaultUser: false})
            const {engine, memory} = await loadFullEngine()
            const sync = connectSyncToEngine(engine, memory, source)
            await sync.settle(); engine.bind(); await sync.settle()
            engine.play()
            for (let quantum = 0; quantum < 4; quantum++) {engine.render()}
            expect(isPlaying(engine, memory)).toBe(true)
            engine[command]()
            expect(isPlaying(engine, memory)).toBe(false)
        })
    }
})
