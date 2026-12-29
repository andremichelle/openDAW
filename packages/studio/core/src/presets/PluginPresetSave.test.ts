// @vitest-environment node
// A preset of a user for the device of an installed plugin: named by the plugin, recognized from its file, copied in place.
import {beforeAll, describe, expect, it} from "vitest"
import {asInstanceOf, UUID} from "@opendaw/lib-std"
import {EffectDeviceSchemaBox, PrimitiveField} from "@opendaw/lib-box"
import {PluginBoxes, PluginDeviceKey, PluginDevices, PluginPresets, PresetDecoder, PresetEncoder, PresetHeader, ProjectSkeleton, TransferUtils} from "@opendaw/studio-adapters"
import {effectPlugin} from "../plugins/PluginArchives.test-helper"
import {PluginPackages} from "../plugins/PluginPackages"
import {PresetInspector} from "./PresetInspector"

const Id = "acme.usersound"
const Width = {10: {type: "float32", name: "width", value: 0.5, constraints: "unipolar", unit: "%"}}

const deviceOf = (width: number): EffectDeviceSchemaBox => {
    const {boxGraph, mandatoryBoxes: {primaryAudioUnitBox}} = ProjectSkeleton.empty({createDefaultUser: false, createOutputMaximizer: false})
    boxGraph.beginTransaction()
    const box = PluginDevices.createEffect(boxGraph, `${Id}:DeviceBox`, UUID.generate(), box => box.host.refer(primaryAudioUnitBox.audioEffects))
    PluginDevices.applyCreate(box, {width}, {})
    boxGraph.endTransaction()
    return box
}
const widthOf = (box: EffectDeviceSchemaBox): number =>
    asInstanceOf(PluginBoxes.fieldAt(box, "width"), PrimitiveField).getValue() as number

describe("a user preset of an installed plugin", () => {
    beforeAll(async () => {await PluginPackages.install(effectPlugin(Id, "1.0.0", Width))})

    it("is named by the plugin and recognized from its file alone", () => {
        const box = deviceOf(0.25)
        expect(PluginDeviceKey.ofBox(box).unwrap()).toBe(`plugin:${Id}`)
        const bytes = PresetEncoder.encodeEffects([box], PresetHeader.ChainKind.Audio)
        expect(PresetInspector.inspect(new Uint8Array(bytes)).unwrap("inspected"))
            .toEqual({category: "audio-effect", name: `Plugin ${Id}`, device: `plugin:${Id}`})
    })
    it("gives its values to a device that stays", () => {
        const bytes = PresetEncoder.encodeEffects([deviceOf(0.25)], PresetHeader.ChainKind.Audio)
        const target = deviceOf(0.75)
        const source = asInstanceOf(PresetDecoder.readDevice(bytes, "audio-effect").unwrap("device"), EffectDeviceSchemaBox)
        expect([source, target].map(device => TransferUtils.deviceDependencies(device).length)).toEqual([0, 0])
        target.graph.beginTransaction()
        PluginPresets.copy(source, target)
        target.graph.endTransaction()
        expect(widthOf(target)).toBeCloseTo(0.25)
        expect(PresetDecoder.readDevice(bytes, "midi-effect").isEmpty()).toBe(true)
    })
})
