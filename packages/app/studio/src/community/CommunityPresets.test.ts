import {describe, expect, it, vi} from "vitest"
import {ByteArrayOutput, Option, UUID} from "@opendaw/lib-std"
import {BoxGraph} from "@opendaw/lib-box"
import {AudioFileBox, BoxIO, SoundfontFileBox} from "@opendaw/studio-boxes"
import {PresetHeader} from "@opendaw/studio-adapters"
import {PresetDevices} from "@/opendaw-api/CommunityIndex"
import {CommunityPresetIndex} from "./CommunityPresetIndex"

vi.hoisted(() => {
    if (Reflect.get(globalThis, "AudioWorkletNode") === undefined) {Reflect.set(globalThis, "AudioWorkletNode", class {})}
})

vi.mock("@/opendaw-api", () => ({OpenSampleAPI: {}, OpenSoundfontAPI: {}}))
vi.mock("@/community/CommunitySampleAPI", () => ({CommunitySampleAPI: {}}))

const Devices: PresetDevices = {
    isInstrument: (key: string): key is never => ["Vaporisateur", "Nano", "plugin:acme.synth"].includes(key),
    isAudioEffect: (key: string): key is never => ["Delay", "plugin:acme.tremolo"].includes(key),
    isMidiEffect: (key: string): key is never => ["Arpeggio"].includes(key)
}

const entry = (overrides: Record<string, unknown> = {}) => ({
    uuid: "640a9318-9e11-4b34-b791-317fc5a30dab",
    name: "Warm Pad",
    description: "A slow pad.",
    category: "instrument",
    device: "Vaporisateur",
    tags: ["pad"],
    licence: "community",
    author: {handle: "ana", displayName: "Ana"},
    page: "https://opendaw.community/@ana/presets/warm-pad",
    file: "https://opendaw.community/api/publish/presets/file/abc.odp",
    size: 1234,
    created: 1,
    modified: 2,
    hasTimeline: false,
    samples: [],
    soundfonts: [],
    ...overrides
})

describe("CommunityPresetIndex", () => {
    it("reads the community's index and credits the member", () => {
        const [first] = CommunityPresetIndex.parse({version: 1, presets: [entry()]})
        const meta = CommunityPresetIndex.toPresetMeta(first, Devices).unwrap()
        expect(meta).toMatchObject({category: "instrument", device: "Vaporisateur", author: "Ana", license: "openDAW Community Licence"})
        expect(meta).toMatchObject({authorUrl: "https://opendaw.community/@ana"})
    })
    it("skips an entry it does not understand, never the whole index", () => {
        const entries = CommunityPresetIndex.parse({
            version: 1, presets: [entry({category: "plugin"}), entry({licence: "gpl"}), {name: "half"}, entry()]
        })
        expect(entries.length).toBe(1)
    })
    it("leaves out a device this studio does not know, and reads racks and chains", () => {
        const [unknown, rack, chain] = CommunityPresetIndex.parse({
            version: 1, presets: [
                entry({device: "Future"}),
                entry({category: "audio-unit", device: undefined, instrument: "Nano"}),
                entry({category: "audio-effect-chain", device: undefined, samples: ["640a9318-9e11-4b34-b791-317fc5a30dab"]})
            ]
        })
        expect(CommunityPresetIndex.toPresetMeta(unknown, Devices).isEmpty()).true
        expect(CommunityPresetIndex.toPresetMeta(rack, Devices).unwrap()).toMatchObject({category: "audio-unit", instrument: "Nano"})
        expect(CommunityPresetIndex.toPresetMeta(chain, Devices).unwrap().download?.samples).toHaveLength(1)
    })
    it("reads the presets of odPlugs by the plugin's key", () => {
        const metas = CommunityPresetIndex.parse({
            version: 1, presets: [
                entry({device: "plugin:acme.synth"}),
                entry({category: "audio-effect", device: "plugin:acme.tremolo"}),
                entry({category: "audio-unit", device: undefined, instrument: "plugin:acme.synth"}),
                entry({category: "audio-effect-chain", device: undefined, odplugs: ["acme.tremolo"]})
            ]
        }).map(each => CommunityPresetIndex.toPresetMeta(each, Devices).unwrap())
        expect(metas[0]).toMatchObject({category: "instrument", device: "plugin:acme.synth"})
        expect(metas[1]).toMatchObject({category: "audio-effect", device: "plugin:acme.tremolo"})
        expect(metas[2]).toMatchObject({category: "audio-unit", instrument: "plugin:acme.synth"})
        expect(metas[3].download).toMatchObject({samples: [], plugins: ["acme.tremolo"]})
    })
    it("takes the download size, unknown when missing or when a plugin has to be installed", () => {
        const samples = ["640a9318-9e11-4b34-b791-317fc5a30dab"]
        const sizes = CommunityPresetIndex.parse({
            version: 1, presets: [
                entry({samples, downloadSize: 329724}),
                entry({samples}),
                entry({samples, downloadSize: 329724, odplugs: ["acme.tremolo"]})
            ]
        }).map(each => CommunityPresetIndex.toPresetMeta(each, Devices).unwrap().download?.size)
        expect(sizes).toEqual([329724, 0, 0])
    })
    it("refuses an index of another version", () => {
        expect(() => CommunityPresetIndex.parse({version: 2, presets: []})).toThrow()
    })
})

describe("CommunityPresetShare", () => {
    const presetOf = (fill: (graph: BoxGraph<BoxIO.TypeMap>) => void): ArrayBuffer => {
        const graph = new BoxGraph<BoxIO.TypeMap>(Option.wrap(BoxIO.create))
        graph.beginTransaction()
        // left open: the boxes alone, without the devices that would use them (validation asks for those)
        fill(graph)
        const output = ByteArrayOutput.create()
        output.writeInt(PresetHeader.MAGIC_HEADER_OPEN)
        output.writeInt(PresetHeader.FORMAT_VERSION)
        output.writeBytes(new Int8Array(graph.toArrayBuffer()))
        return output.toArrayBuffer() as ArrayBuffer
    }
    const kick = "0b4c3d4e-5f60-4172-8394-a5b6c7d8e9f0"
    const cloudSnare = "1b4c3d4e-5f60-4172-8394-a5b6c7d8e9f0"
    const font = "2b4c3d4e-5f60-4172-8394-a5b6c7d8e9f0"

    it("reads the samples and soundfonts a preset plays, by name", async () => {
        const {CommunityPresetShare} = await import("./CommunityPresetShare")
        const bytes = presetOf(graph => {
            AudioFileBox.create(graph, UUID.parse(kick), box => box.fileName.setValue("Kick 01"))
            AudioFileBox.create(graph, UUID.parse(cloudSnare), box => box.fileName.setValue("Snare"))
            SoundfontFileBox.create(graph, UUID.parse(font), box => box.fileName.setValue("Piano"))
        })
        const assets = CommunityPresetShare.assetsOf(bytes)
        expect(assets.map(({kind, name}) => `${kind}:${name}`).sort()).toEqual(["sample:Kick 01", "sample:Snare", "soundfont:Piano"])
        const missing = CommunityPresetShare.missing(assets, {samples: new Set([cloudSnare]), soundfonts: new Set([font])})
        expect(missing.map(({name}) => name)).toEqual(["Kick 01"])
        expect(CommunityPresetShare.refusal(missing))
            .toBe("Kick 01 is a sample of your own. Upload it as a community sample, then share the preset again.")
    })
    it("names the first and counts the others", async () => {
        const {CommunityPresetShare} = await import("./CommunityPresetShare")
        const message = CommunityPresetShare.refusal([
            {kind: "soundfont", uuid: font, name: "Piano"},
            {kind: "sample", uuid: kick, name: "Kick 01"}
        ])
        expect(message).toBe("Piano is a soundfont of your own. A shared preset uses soundfonts from openDAW's cloud. " +
            "The preset uses 1 more of your own (Kick 01).")
    })
})
