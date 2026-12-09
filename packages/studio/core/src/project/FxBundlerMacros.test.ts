import {describe, expect, it} from "vitest"
import {isDefined, Option, Terminable, UUID} from "@opendaw/lib-std"
import {
    FxBundler,
    InstrumentFactories,
    PresetDecoder,
    PresetEncoder,
    PresetHeader,
    ProjectSkeleton,
    PluginDevices
} from "@opendaw/studio-adapters"
import {AudioFxBundlerBox, AudioUnitBox, FxBundlerMacroBox, FxBundlerMappingBox} from "@opendaw/studio-boxes"
import {EffectFactories} from "../EffectFactories"
import type {ProjectEnv} from "./ProjectEnv"
import type {Project} from "./Project"
import {DeviceFields, BooleanField, EffectDeviceSchemaBox, Float32Field} from "@opendaw/lib-box"

// Macros and mappings belong to their bundler: they travel with it, never with a single device copied out of it,
// and a mapping whose device leaves the bundler goes.

if (!isDefined(Reflect.get(globalThis, "AudioWorkletNode"))) {
    Reflect.set(globalThis, "AudioWorkletNode", class {})
}

const createSampleManager = () => ({
    getOrCreate: (uuid: UUID.Bytes) => ({
        get data() {return Option.None},
        get peaks() {return Option.None},
        get uuid() {return uuid},
        get state() {return {type: "idle"} as const},
        invalidate() {},
        subscribe: () => Terminable.Empty
    }),
    record: () => {}, invalidate: () => {}, remove: () => {}, register: () => Terminable.Empty
})

const createEnv = (): ProjectEnv => ({
    audioContext: {
        currentTime: 0, sampleRate: 48000,
        createGain: () => ({connect: () => {}, disconnect: () => {}, gain: {value: 1}}),
        createStereoPanner: () => ({connect: () => {}, disconnect: () => {}, pan: {value: 0}}),
        createChannelSplitter: () => ({connect: () => {}, disconnect: () => {}}),
        createChannelMerger: () => ({connect: () => {}, disconnect: () => {}})
    },
    audioWorklets: undefined, sampleManager: createSampleManager(),
    soundfontManager: undefined, sampleService: undefined, soundfontService: undefined
}) as unknown as ProjectEnv

const createProject = async (): Promise<Project> => {
    const {Project} = await import("./Project")
    return Project.fromSkeleton(createEnv(), ProjectSkeleton.empty({createDefaultUser: true, createOutputMaximizer: false}))
}

const count = (project: Project, type: typeof FxBundlerMacroBox | typeof FxBundlerMappingBox | typeof AudioFxBundlerBox): number =>
    project.boxGraph.boxes().filter(box => box instanceof type).length

const setup = async () => {
    const project = await createProject()
    const {api, boxGraph} = project
    const scene = project.editing.modify(() => {
        const {audioUnitBox} = api.createAnyInstrument(InstrumentFactories.Vaporisateur)
        const bundler = api.insertEffect(audioUnitBox.audioEffects, EffectFactories.AudioNamed.AudioFxBundler) as AudioFxBundlerBox
        const delay = api.insertEffect(bundler.audioEffects, EffectFactories.AudioNamed.Delay) as EffectDeviceSchemaBox
        const macro = FxBundlerMacroBox.create(boxGraph, UUID.generate(), box => {
            box.bundler.refer(bundler.macros)
            box.label.setValue("Space")
        })
        FxBundlerMappingBox.create(boxGraph, UUID.generate(), box => {
            box.macro.refer(macro.mappings)
            box.target.refer(DeviceFields.typed(delay, "feedback", Float32Field))
        })
        return {audioUnitBox, bundler, delay}
    }).unwrap()
    return {project, ...scene}
}

describe("FX Bundler macros", () => {
    it("copying a device out of a bundler leaves the macro and its mapping behind", async () => {
        const {project, audioUnitBox, delay} = await setup()
        const copies = project.editing.modify(() => project.api.copyEffects(audioUnitBox.audioEffects, [delay], 0)).unwrap()
        expect(copies.length).toBe(1)
        expect(count(project, FxBundlerMacroBox)).toBe(1)
        expect(count(project, FxBundlerMappingBox)).toBe(1)
        expect(count(project, AudioFxBundlerBox), "the bundler is not dragged along").toBe(1)
        project.terminate()
    })

    it("copying the bundler copies its macros with mappings onto the copied devices", async () => {
        const {project, audioUnitBox, bundler} = await setup()
        project.editing.modify(() => project.api.copyEffects(audioUnitBox.audioEffects, [bundler], 1))
        expect(count(project, FxBundlerMacroBox)).toBe(2)
        expect(count(project, FxBundlerMappingBox)).toBe(2)
        const copiedMapping = project.boxGraph.boxes()
            .filter((box): box is FxBundlerMappingBox => box instanceof FxBundlerMappingBox)
            .find(mapping => mapping.target.targetVertex.mapOr(vertex => vertex.box !== bundler.audioEffects.pointerHub.incoming()[0].box, false))
        expect(isDefined(copiedMapping), "the copy maps the copied delay").toBe(true)
        project.terminate()
    })

    it("moving the mapped device out of the bundler removes its mapping, undo restores it", async () => {
        const {project, audioUnitBox, delay} = await setup()
        project.editing.modify(() => project.api.moveEffects(audioUnitBox.audioEffects, [delay], 0))
        expect(count(project, FxBundlerMappingBox)).toBe(0)
        expect(count(project, FxBundlerMacroBox), "the macro stays").toBe(1)
        project.editing.undo()
        expect(count(project, FxBundlerMappingBox)).toBe(1)
        project.terminate()
    })

    it("moving a bundler into its own chain is refused", async () => {
        const {project, bundler} = await setup()
        project.editing.modify(() => project.api.moveEffects(bundler.audioEffects, [bundler], 0))
        expect(bundler.host.targetVertex.mapOr(vertex => vertex.box instanceof AudioUnitBox, false)).toBe(true)
        project.terminate()
    })

    it("a device preset from inside a bundler carries no macro, a bundler preset carries them all", async () => {
        const {project, audioUnitBox, bundler, delay} = await setup()
        const deviceBytes = PresetEncoder.encodeEffects([delay], PresetHeader.ChainKind.Audio)
        const bundlerBytes = PresetEncoder.encodeEffects([bundler], PresetHeader.ChainKind.Audio)
        project.editing.modify(() => {
            PresetDecoder.insertEffectChain(deviceBytes, audioUnitBox.audioEffects, 0, PresetHeader.ChainKind.Audio)
        })
        expect(count(project, FxBundlerMacroBox)).toBe(1)
        expect(count(project, FxBundlerMappingBox)).toBe(1)
        project.editing.modify(() => {
            PresetDecoder.insertEffectChain(bundlerBytes, audioUnitBox.audioEffects, 0, PresetHeader.ChainKind.Audio)
        })
        expect(count(project, FxBundlerMacroBox)).toBe(2)
        expect(count(project, FxBundlerMappingBox)).toBe(2)
        project.terminate()
    })

    it("a macro created after a delete takes a fresh index and name", async () => {
        const {project, bundler} = await setup()
        const [second, third] = project.editing.modify(() => [FxBundler.createMacro(bundler), FxBundler.createMacro(bundler)]).unwrap()
        expect([second.index.getValue(), third.index.getValue()]).toEqual([1, 2])
        project.editing.modify(() => second.delete())
        const fourth = project.editing.modify(() => FxBundler.createMacro(bundler)).unwrap()
        expect(fourth.index.getValue()).toBe(3)
        expect(fourth.label.getValue()).toBe("Macro 4")
        project.terminate()
    })

    it("a switch maps with a full step towards its other position, a number with half", async () => {
        const {project, bundler, delay} = await setup()
        const [macro, stereoTool] = project.editing.modify(() => [FxBundler.createMacro(bundler),
            PluginDevices.createEffect(project.boxGraph, "StereoToolDeviceBox", UUID.generate(), box => {
                box.host.refer(bundler.audioEffects)
                box.index.setValue(1)
                DeviceFields.typed(box, "invertR", BooleanField).setValue(true)
            })] as const).unwrap()
        const [off, on, number] = project.editing.modify(() => [FxBundler.map(macro, DeviceFields.typed(stereoTool, "invertL", BooleanField)),
            FxBundler.map(macro, DeviceFields.typed(stereoTool, "invertR", BooleanField)), FxBundler.map(macro, DeviceFields.typed(delay, "wet", Float32Field))]).unwrap()
        expect([off.min.getValue(), off.max.getValue()]).toEqual([0, 1])
        expect([on.min.getValue(), on.max.getValue()]).toEqual([0, -1])
        expect([number.min.getValue(), number.max.getValue()]).toEqual([0, 0.5])
        expect(FxBundler.mappingOf(macro, DeviceFields.typed(stereoTool, "invertL", BooleanField)).unwrapOrNull()).toBe(off)
        expect(FxBundler.isMapped(macro, DeviceFields.typed(stereoTool, "swap", BooleanField))).toBe(false)
        project.terminate()
    })

    it("an outer bundler owns its chain and an inner bundler's controls, never the devices inside that one", async () => {
        const {project, bundler, delay} = await setup()
        const [inner, innerDelay, innerMacro] = project.editing.modify(() => {
            const innerBundler = AudioFxBundlerBox.create(project.boxGraph, UUID.generate(), box => {
                box.host.refer(bundler.audioEffects)
                box.index.setValue(1)
            })
            const deep = PluginDevices.createEffect(project.boxGraph, "DelayDeviceBox", UUID.generate(), box => {
                box.host.refer(innerBundler.audioEffects)
                box.index.setValue(0)
            })
            return [innerBundler, deep, FxBundler.createMacro(innerBundler)] as const
        }).unwrap()
        expect(FxBundler.ownerOf(delay).unwrapOrNull()).toBe(bundler)
        expect(FxBundler.ownerOf(inner).unwrapOrNull()).toBe(bundler)
        expect(FxBundler.ownerOf(innerMacro).unwrapOrNull()).toBe(bundler)
        expect(FxBundler.ownerOf(innerDelay).unwrapOrNull()).toBe(inner)
        const outerMacro = project.editing.modify(() => FxBundler.createMacro(bundler)).unwrap()
        expect(FxBundler.ownerOf(outerMacro).isEmpty()).toBe(true)
        project.terminate()
    })

    const nested = async () => {
        const base = await setup()
        const {project, bundler} = base
        const scene = project.editing.modify(() => {
            const inner = AudioFxBundlerBox.create(project.boxGraph, UUID.generate(), box => {
                box.host.refer(bundler.audioEffects)
                box.index.setValue(1)
            })
            const innerMacro = FxBundler.createMacro(inner)
            const outerMacro = FxBundler.createMacro(bundler)
            const onInner = FxBundler.map(outerMacro, innerMacro.value)
            return {inner, innerMacro, outerMacro, onInner}
        }).unwrap()
        return {...base, ...scene}
    }

    const alive = (box: FxBundlerMappingBox): boolean => box.graph.findBox(box.address.uuid).nonEmpty()

    it("copying only the inner bundler leaves the outer macro's mapping behind, copying the outer keeps it", async () => {
        const {project, audioUnitBox, bundler, inner} = await nested()
        const before = count(project, FxBundlerMappingBox)
        project.editing.modify(() => project.api.copyEffects(audioUnitBox.audioEffects, [inner], 0))
        expect(count(project, FxBundlerMappingBox), "no mapping comes along with the inner copy").toBe(before)
        project.editing.modify(() => project.api.copyEffects(audioUnitBox.audioEffects, [bundler], 0))
        expect(count(project, FxBundlerMappingBox), "the outer copy brings both of its mappings").toBe(before + 2)
        project.terminate()
    })

    it("moving the inner bundler out removes the outer macro's mapping, undo restores it", async () => {
        const {project, audioUnitBox, inner, onInner} = await nested()
        project.editing.modify(() => project.api.moveEffects(audioUnitBox.audioEffects, [inner], 0))
        expect(alive(onInner)).toBe(false)
        project.editing.undo()
        expect(count(project, FxBundlerMappingBox)).toBe(2)
        expect(alive(onInner)).toBe(true)
        project.terminate()
    })

    it("reordering inside the bundler and moving the whole bundler keep every mapping", async () => {
        const {project, audioUnitBox, bundler, delay} = await nested()
        project.editing.modify(() => project.api.moveEffects(bundler.audioEffects, [delay], 2))
        expect(count(project, FxBundlerMappingBox)).toBe(2)
        project.editing.modify(() => project.api.moveEffects(audioUnitBox.audioEffects, [bundler], 0))
        expect(count(project, FxBundlerMappingBox)).toBe(2)
        project.terminate()
    })

    it("a device moved into the inner bundler leaves the outer macro's reach", async () => {
        const {project, delay, inner} = await nested()
        project.editing.modify(() => project.api.moveEffects(inner.audioEffects, [delay], 0))
        expect(project.boxGraph.boxes().filter((box): box is FxBundlerMappingBox => box instanceof FxBundlerMappingBox)
            .some(mapping => mapping.target.targetVertex.mapOr(vertex => vertex.box === delay, false))).toBe(false)
        project.terminate()
    })

    it("the inner bundler moved into a sibling bundler leaves the outer macro's reach", async () => {
        const {project, bundler, inner, onInner} = await nested()
        const sibling = project.editing.modify(() => AudioFxBundlerBox.create(project.boxGraph, UUID.generate(), box => {
            box.host.refer(bundler.audioEffects)
            box.index.setValue(2)
        })).unwrap()
        project.editing.modify(() => project.api.moveEffects(sibling.audioEffects, [inner], 0))
        expect(alive(onInner)).toBe(false)
        project.terminate()
    })
})
