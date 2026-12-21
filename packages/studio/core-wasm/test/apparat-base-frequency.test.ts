// #637: an Apparat script reads the project's tuning reference (RootBox.baseFrequency) as the `baseFrequency`
// global, live: an edit reaches the running script without a reload.
import {describe, expect, it} from "vitest"
import {UUID} from "@opendaw/lib-std"
import {ApparatDeviceBox, AudioUnitBox} from "@opendaw/studio-boxes"
import {ProjectSkeleton, ScriptCompiler} from "@opendaw/studio-adapters"
import {loadFullEngine} from "./helpers/load-full-engine"
import {connectSyncToEngine} from "./helpers/connect-sync"

// writes a constant baseFrequency / 10000, so the output level reads the global back
const CODE = `class Processor {
    process(output, block) {
        const [l, r] = output
        for (let i = block.s0; i < block.s1; i++) {
            l[i] += baseFrequency / 10000
            r[i] += baseFrequency / 10000
        }
    }
}`

describe("apparat baseFrequency", () => {
    it("serves the project's A4 to the script and follows a live edit", async () => {
        const {boxGraph: source, mandatoryBoxes: {rootBox, primaryAudioBusBox}} =
            ProjectSkeleton.empty({createOutputMaximizer: false, createDefaultUser: false})
        source.beginTransaction()
        const unit = AudioUnitBox.create(source, UUID.generate(), box => {
            box.collection.refer(rootBox.audioUnits)
            box.output.refer(primaryAudioBusBox.input)
            box.index.setValue(1)
        })
        const apparat = ApparatDeviceBox.create(source, UUID.generate(), box => {
            box.host.refer(unit.input)
            box.code.setValue("// @apparat js 1 1\n" + CODE)
        })
        source.endTransaction()
        const uuid = UUID.toString(apparat.address.uuid)
        new Function(ScriptCompiler.wrap(
            {headerTag: "apparat", registryName: "apparatProcessors", functionName: "apparat"}, uuid, 1, CODE))()
        const {engine, memory} = await loadFullEngine()
        const sync = connectSyncToEngine(engine, memory, source)
        await sync.settle(); engine.bind(); await sync.settle()
        engine.set_metronome_enabled(0)
        const half = (engine.output_len() >>> 0) / 2
        const level = (): number => {
            engine.stop(); engine.play()
            for (let quantum = 0; quantum < 8; quantum++) {engine.render()}
            return new Float32Array(memory.buffer, engine.output_ptr(), half)[half - 1]
        }
        expect(level()).toBeCloseTo(0.044, 5)
        source.beginTransaction()
        rootBox.baseFrequency.setValue(432)
        source.endTransaction()
        await sync.settle()
        expect(level()).toBeCloseTo(0.0432, 5)
        sync.close()
    }, 30000)
})
