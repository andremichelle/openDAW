// Editing ONE parameter of a plugin must push ONLY that parameter to ONLY that plugin — never re-push the
// other plugins in the unit (which would glide e.g. a surviving delay). This drives the real engine + devices,
// changes the delay's `feedback` field, and asserts exactly ONE parameter push results.

import {describe, expect, it} from "vitest"
import * as path from "node:path"
import {readFileSync} from "node:fs"
import {ProjectSkeleton} from "@opendaw/studio-adapters"
import {decodeSteps, readCommits, stepForward} from "./helpers/sync-log"
import {loadFullEngine} from "./helpers/load-full-engine"
import {connectSyncToEngine} from "./helpers/connect-sync"
import {EffectDeviceSchemaBox, DeviceFields, Float32Field} from "@opendaw/lib-box"
import {asDefined} from "@opendaw/lib-std"

const ODSL = path.resolve(__dirname, "./fixtures/odsl/test.odsl")

describe("editing one parameter touches no other plugin", () => {
    it("changing the delay's feedback pushes exactly one parameter", async () => {
        const commits = readCommits(new Uint8Array(readFileSync(ODSL)).buffer as ArrayBuffer)
        const {engine, memory} = await loadFullEngine()
        const pushes = () => engine.param_push_count() >>> 0
        const {boxGraph: source} = ProjectSkeleton.decode(commits[0].payload)
        const steps = decodeSteps(commits)
        const sync = connectSyncToEngine(engine, memory, source)
        await sync.settle(); engine.bind()

        // Build the whole project (the delay is live in a unit that also has an instrument + other plugins).
        for (let at = 0; at < steps.length; at++) {stepForward(source, steps[at]); await sync.settle()}
        engine.play()
        for (let q = 0; q < 64; q++) {engine.render()}

        const delay = source.boxes().find((box): box is EffectDeviceSchemaBox => (box instanceof EffectDeviceSchemaBox && box.name === "DelayDeviceBox"))
        expect(delay).toBeDefined()

        // Change ONE parameter (feedback). This sets the unit's automation-dirty flag, which re-binds the unit's
        // automation. It must push ONLY the changed feedback parameter — not the delay's other 12 params, and
        // not the instrument's params (before the fix it re-pushed every parameter in the unit via fresh handles).
        const before = DeviceFields.typed(asDefined(delay, "delay"), "feedback", Float32Field).getValue()
        const p0 = pushes()
        source.beginTransaction()
        DeviceFields.typed(asDefined(delay, "delay"), "feedback", Float32Field).setValue(before < 0.5 ? 0.7 : 0.3)
        source.endTransaction()
        await sync.settle()
        for (let q = 0; q < 16; q++) {engine.render()}
        console.log(`param pushes from a single feedback edit: ${pushes() - p0}`)
        expect(pushes() - p0).toBe(1)
    })
})
