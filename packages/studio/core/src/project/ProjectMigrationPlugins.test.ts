// A project's plugin boxes are upgraded by their plugins' migrations when it opens (plans/opendaw-plugins.md,
// decision 16): ProjectMigration runs every installed migration on the boxes of its plugin.
import {describe, expect, it} from "vitest"
import {UUID} from "@opendaw/lib-std"
import {PluginDevices, PluginMigrations, ProjectSkeleton} from "@opendaw/studio-adapters"
import {ProjectMigration} from "./ProjectMigration"
import {ProjectEnv} from "./ProjectEnv"

const env = {sampleManager: {getOrCreate: () => {throw new Error("unused")}}} as unknown as ProjectEnv

describe("ProjectMigration with plugins", () => {
    it("runs the installed migrations on the boxes of their plugin", async () => {
        const skeleton = ProjectSkeleton.empty({createDefaultUser: false, createOutputMaximizer: false})
        const {boxGraph, mandatoryBoxes: {primaryAudioUnitBox}} = skeleton
        boxGraph.beginTransaction()
        const waveshaper = PluginDevices.createEffect(boxGraph, "WaveshaperDeviceBox", UUID.generate(),
            box => box.host.refer(primaryAudioUnitBox.audioEffects))
        boxGraph.endTransaction()
        const migrated: Array<string> = []
        PluginMigrations.install(["WaveshaperDeviceBox"], {default: (_context, box) => {migrated.push(UUID.toString(box.address.uuid))}})
        await ProjectMigration.migrate(env, skeleton)
        PluginMigrations.uninstall(["WaveshaperDeviceBox"])
        expect(migrated).toEqual([UUID.toString(waveshaper.address.uuid)])
    })
})
