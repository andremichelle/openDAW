import {beforeAll, describe, expect, it, vi} from "vitest"
import {asInstanceOf, DefaultObservableValue, Exec, Option, UUID} from "@opendaw/lib-std"
import {EffectDeviceSchemaBox, PrimitiveField, SchemaRegistry} from "@opendaw/lib-box"
import {Pointers} from "@opendaw/studio-enums"

vi.hoisted(() => {
    if (Reflect.get(globalThis, "AudioWorkletNode") === undefined) {Reflect.set(globalThis, "AudioWorkletNode", class {})}
})

import {PluginBoxes, PluginCatalogue, PluginDevices, PluginPresets, ProjectSkeleton} from "@opendaw/studio-adapters"
import {PluginPresetFiles, PresetEntry} from "@opendaw/studio-core"
import {PluginPresetChoice} from "./PluginPresetChoice"

const NAME = "acme.steps:StepsDeviceBox"

const entry = (uuid: string, name: string): PresetEntry =>
    ({uuid, name, category: "audio-effect", device: "plugin:acme.steps", source: "user", description: "", created: 0, modified: 0}) as PresetEntry

describe("PluginPresetChoice", () => {
    const mine = [entry("a", "Mine"), entry("b", "Mine Too")]
    const depths: Record<string, number> = {a: 0.1, b: 0.2}
    const file = PluginPresets.parse({presets: [{name: "First", values: {depth: 0.3}}, {name: "Second", values: {depth: 0.4}}]})
    beforeAll(() => {
        SchemaRegistry.register({
            type: "box", tags: {type: "device", "device-type": "audio-effect"},
            class: {
                name: NAME, fields: {
                    1: {type: "pointer", name: "host", pointerType: Pointers.AudioEffectHost, mandatory: true},
                    2: {type: "int32", name: "index", constraints: "index", unit: ""}, 3: {type: "string", name: "label"},
                    4: {type: "boolean", name: "enabled", value: true}, 5: {type: "boolean", name: "minimized", value: false},
                    10: {type: "float32", name: "depth", value: 0.5, constraints: "unipolar", unit: ""}
                }
            }
        })
        vi.spyOn(PluginCatalogue, "added", "get").mockReturnValue([{id: "acme.steps", boxType: NAME}] as never)
        vi.spyOn(PluginPresetFiles, "of").mockReturnValue(Option.wrap(file))
    })
    const create = (saved: ReadonlyArray<PresetEntry>) => {
        const {boxGraph, mandatoryBoxes: {primaryAudioUnitBox}} = ProjectSkeleton.empty({createDefaultUser: false, createOutputMaximizer: false})
        const modify = (edit: Exec): void => {
            boxGraph.beginTransaction()
            edit()
            boxGraph.endTransaction()
        }
        const devices: Array<EffectDeviceSchemaBox> = []
        modify(() => devices.push(PluginDevices.createEffect(boxGraph, NAME, UUID.generate(), box => box.host.refer(primaryAudioUnitBox.audioEffects))))
        const [box] = devices
        const setDepth = (value: number): void => modify(() => asInstanceOf(PluginBoxes.fieldAt(box, "depth"), PrimitiveField).setValue(value))
        const construct = {
            project: {editing: {modify}}, adapter: {type: "audio-effect", box}, box, presets: {
                presetsFor: () => saved, cursorFor: () => Option.None, clearCursor: () => {}, userIndex: new DefaultObservableValue([]),
                applyPresetTo: async (_: unknown, preset: PresetEntry) => {
                    await Promise.resolve()
                    setDepth(depths[preset.uuid])
                    PluginPresetChoice.choose(box, preset)
                }
            }
        } as unknown as PluginPresetChoice.Construct
        const now = () => PluginPresetChoice.nameOf(construct).unwrapOrUndefined()
        const step = async (direction: -1 | 1) => {
            await PluginPresetChoice.step(construct, direction)
            return now()
        }
        return {construct, box, setDepth, now, step}
    }

    it("goes through the user's presets, then the plugin's, and back", async () => {
        const {construct, now, step} = create(mine)
        expect(now()).toBeUndefined()
        expect(PluginPresetChoice.next(construct, -1).isEmpty()).toBe(true)
        expect([await step(1), await step(1), await step(1), await step(1)]).toEqual(["Mine", "Mine Too", "First", "Second"])
        expect(PluginPresetChoice.next(construct, 1).isEmpty()).toBe(true)
        expect([await step(-1), await step(-1), await step(-1)]).toEqual(["First", "Mine Too", "Mine"])
        expect(PluginPresetChoice.next(construct, -1).isEmpty()).toBe(true)
    })
    it("loses no click while a preset is read", async () => {
        const {construct, now} = create(mine)
        await Promise.all([PluginPresetChoice.step(construct, 1), PluginPresetChoice.step(construct, 1), PluginPresetChoice.step(construct, 1)])
        expect(now()).toBe("First")
    })
    it("marks a changed preset and goes on from it", async () => {
        const {setDepth, now, step} = create(mine)
        await step(1)
        setDepth(0.77)
        expect(now()).toBe("Mine *")
        expect(await step(1)).toBe("Mine Too")
    })
    it("goes on from a preset the device was saved as", async () => {
        const {box, setDepth, now, step} = create(mine)
        setDepth(0.66)
        PluginPresetChoice.choose(box, mine[1])
        expect(now()).toBe("Mine Too")
        expect(await step(1)).toBe("First")
    })
    it("has the plugin's alone when nothing was saved", async () => {
        const {step} = create([])
        expect([await step(1), await step(1), await step(1)]).toEqual(["First", "Second", "Second"])
    })
})
