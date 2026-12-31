import {beforeAll, describe, expect, it, vi} from "vitest"
import {asInstanceOf, DefaultObservableValue, Exec, Option, UUID} from "@opendaw/lib-std"
import {EffectDeviceSchemaBox, PrimitiveField, SchemaRegistry} from "@opendaw/lib-box"
import {AnimationFrame} from "@opendaw/lib-dom"
import {Pointers} from "@opendaw/studio-enums"

vi.hoisted(() => {
    if (Reflect.get(globalThis, "AudioWorkletNode") === undefined) {Reflect.set(globalThis, "AudioWorkletNode", class {})}
})

import {PluginBoxes, PluginCatalogue, PluginDevices, PluginPresets, ProjectSkeleton} from "@opendaw/studio-adapters"
import {PluginPresetFiles, PresetEntry} from "@opendaw/studio-core"
import {PresetOrigins} from "@/ui/browse/PresetOrigins"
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
                    10: {type: "float32", name: "depth", value: 0.5, constraints: "unipolar", unit: ""},
                    11: {type: "float32", name: "rate", value: 0.5, constraints: "unipolar", unit: ""}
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
        const communityIndex = new DefaultObservableValue<ReadonlyArray<PresetEntry>>([])
        const set = (path: string) => (value: number): void => modify(() => asInstanceOf(PluginBoxes.fieldAt(box, path), PrimitiveField).setValue(value))
        const [setDepth, setRate] = [set("depth"), set("rate")]
        const construct = {
            project: {editing: {modify}}, adapter: {type: "audio-effect", box}, box, presets: {
                presetsFor: () => [...saved, ...communityIndex.getValue()], beforePreset: () => PluginPresetChoice.begin(box), clearCursor: () => {},
                userIndex: new DefaultObservableValue([]), cloudIndex: new DefaultObservableValue([]), communityIndex,
                applyPresetTo: async (_: unknown, preset: PresetEntry) => {
                    await Promise.resolve()
                    PluginPresetChoice.begin(box)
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
        return {construct, box, boxGraph, primaryAudioUnitBox, modify, communityIndex, setDepth, setRate, now, step}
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
    it("goes on from the preset an undo brings back", async () => {
        const {construct, now, step, setDepth, setRate} = create(mine)
        await step(1)
        await step(1)
        await step(1)
        setDepth(depths.b)
        expect(now()).toBe("Mine Too")
        setDepth(depths.a)
        expect(now()).toBe("Mine")
        expect(PluginPresetChoice.next(construct, 1).unwrap().name).toBe("Mine Too")
        setRate(0.9)
        expect(now()).toBe("Mine *")
        setRate(0.5)
        setDepth(0.5)
        expect(now()).toBeUndefined()
        expect(PluginPresetChoice.next(construct, 1).unwrap().name).toBe("Mine")
    })
    it("knows no preset of a device that was there before", async () => {
        const {construct, box, boxGraph, primaryAudioUnitBox, modify, step} = create(mine)
        await step(1)
        const devices: Array<EffectDeviceSchemaBox> = []
        modify(() => {
            box.delete()
            devices.push(PluginDevices.createEffect(boxGraph, NAME, UUID.generate(), box => box.host.refer(primaryAudioUnitBox.audioEffects)))
        })
        const [fresh] = devices
        const other = {...construct, adapter: {type: "audio-effect", box: fresh}, box: fresh} as unknown as PluginPresetChoice.Construct
        expect(PluginPresetChoice.nameOf(other).isEmpty()).toBe(true)
        expect(PluginPresetChoice.next(other, 1).unwrap().name).toBe("Mine")
    })
    it("knows the preset a new device was placed with", () => {
        const {construct, boxGraph, primaryAudioUnitBox, modify} = create(mine)
        const devices: Array<EffectDeviceSchemaBox> = []
        PresetOrigins.placing(boxGraph, mine[1], () => modify(() =>
            devices.push(PluginDevices.createEffect(boxGraph, NAME, UUID.generate(), box => box.host.refer(primaryAudioUnitBox.audioEffects)))))
        const [placed] = devices
        expect(PluginPresetChoice.nameOf({...construct, box: placed}).unwrap()).toBe("Mine Too")
    })
    it("hears of the Community's presets when they arrive", async () => {
        vi.spyOn(AnimationFrame, "once").mockImplementation(exec => {setTimeout(exec, 0)})
        const {construct, communityIndex} = create([])
        const lengths: Array<string> = []
        const subscription = PluginPresetChoice.catchupAndSubscribe(construct, () =>
            lengths.push(PluginPresetChoice.next(construct, 1).mapOr(({name}) => name, "-")))
        communityIndex.setValue([entry("c", "Shared")])
        await vi.waitFor(() => expect(lengths).toEqual(["First", "Shared"]))
        subscription.terminate()
    })
    it("shares with the preset an undo brings back, also after a knob was turned", () => {
        const {box, setDepth, setRate} = create(mine)
        const nameOf = () => PresetOrigins.find(box, mine, () => true)?.name
        const load = (preset: PresetEntry) => {
            PresetOrigins.begin(box)
            setDepth(depths[preset.uuid])
            PresetOrigins.load(box, preset)
        }
        load(mine[0])
        load(mine[1])
        expect(nameOf()).toBe("Mine Too")
        setDepth(depths.a)
        expect(nameOf()).toBe("Mine")
        setRate(0.9)
        expect(nameOf()).toBe("Mine")
        setRate(0.5)
        setDepth(0.5)
        expect(nameOf()).toBeUndefined()
        load({...mine[1], source: "community"})
        expect(nameOf()).toBeUndefined()
        setDepth(depths.a)
        expect(nameOf()).toBe("Mine")
    })
    it("hears of changes in the plugin's other boxes and marks them", async () => {
        const [DEVICE, LANE] = ["acme.lanes:LanesDeviceBox", "acme.lanes:LaneBox"]
        SchemaRegistry.register({
            type: "box", tags: {type: "device", "device-type": "audio-effect"},
            class: {name: DEVICE, fields: {
                1: {type: "pointer", name: "host", pointerType: Pointers.AudioEffectHost, mandatory: true},
                2: {type: "int32", name: "index", constraints: "index", unit: ""}, 3: {type: "string", name: "label"},
                4: {type: "boolean", name: "enabled", value: true}, 5: {type: "boolean", name: "minimized", value: false},
                10: {type: "field", name: "lanes", pointerRules: {accepts: [Pointers.ModuleCollection], mandatory: false}}
            }}
        })
        SchemaRegistry.register({type: "box", class: {name: LANE, fields: {
            1: {type: "pointer", name: "device", pointerType: Pointers.ModuleCollection, mandatory: true},
            2: {type: "int32", name: "index", constraints: "index", unit: ""},
            3: {type: "float32", name: "depth", value: 0.7, constraints: "unipolar", unit: ""}
        }}})
        const {construct, boxGraph, primaryAudioUnitBox, modify} = create([])
        const devices: Array<EffectDeviceSchemaBox> = []
        modify(() => devices.push(PluginDevices.createEffect(boxGraph, DEVICE, UUID.generate(), box => box.host.refer(primaryAudioUnitBox.audioEffects))))
        const [box] = devices
        const lane = (uuid: string, index: number) => [uuid, {name: LANE, fields: {1: "00000000-0000-4000-8000-000000000000/10", 2: index}}]
        const lanes = PluginPresets.parse({presets: [{name: "Two", values: {}, boxes: Object.fromEntries([
            lane("0f1e2d3c-4b5a-4978-8695-a4b3c2d1e0f1", 0), lane("0f1e2d3c-4b5a-4978-8695-a4b3c2d1e0f2", 1)])}]})
        const files = vi.spyOn(PluginPresetFiles, "of").mockReturnValue(Option.wrap(lanes))
        const own = {...construct, adapter: {type: "audio-effect", box}, box} as unknown as PluginPresetChoice.Construct
        const now = () => PluginPresetChoice.nameOf(own).unwrapOrUndefined()
        await PluginPresetChoice.step(own, 1)
        expect(now()).toBe("Two")
        const frames: Array<Exec> = []
        const once = vi.spyOn(AnimationFrame, "once").mockImplementation(exec => {frames.push(exec)})
        const heard = vi.fn()
        const subscription = PluginPresetChoice.catchupAndSubscribe(own, heard)
        const [first, second] = PluginBoxes.collect(PluginBoxes.fieldAt(box, "lanes"))
        vi.useFakeTimers()
        const flush = () => {
            vi.advanceTimersByTime(100)
            frames.splice(0).forEach(exec => exec())
        }
        modify(() => asInstanceOf(PluginBoxes.fieldAt(first, "depth"), PrimitiveField).setValue(0.2 as never))
        flush()
        expect([heard.mock.calls.length, now()]).toEqual([2, "Two *"])
        modify(() => asInstanceOf(PluginBoxes.fieldAt(first, "depth"), PrimitiveField).setValue(0.7 as never))
        flush()
        expect([heard.mock.calls.length, now()]).toEqual([3, "Two"])
        modify(() => PluginBoxes.remove(second))
        flush()
        expect([heard.mock.calls.length, now()]).toEqual([4, "Two *"])
        subscription.terminate()
        vi.useRealTimers()
        once.mockRestore()
        files.mockRestore()
    })
})
