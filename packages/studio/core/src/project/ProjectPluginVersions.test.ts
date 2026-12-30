// @vitest-environment node
// plans/plugin-versions.md section 1: every box names its version, two versions stand side by side in one project
import {beforeAll, describe, expect, it, vi} from "vitest"
import {asInstanceOf, Option, UUID} from "@opendaw/lib-std"
import {BoxGraph, Float32Field, GraphBytes, SchemaBox} from "@opendaw/lib-box"
import {BoxIO} from "@opendaw/studio-boxes"
import {PluginBindings, PluginBoxNames, PluginDevices, PluginResolver, ProjectSkeleton} from "@opendaw/studio-adapters"

const files = vi.hoisted(() => new Map<string, Uint8Array>())

vi.mock("../Workers", () => ({
    Workers: {
        Opfs: {
            exists: async (path: string) => files.has(path) || Array.from(files.keys()).some(key => key.startsWith(`${path}/`)),
            read: async (path: string) => files.get(path) ?? Promise.reject(new Error(`NotFound ${path}`)),
            write: async (path: string, bytes: Uint8Array) => {files.set(path, bytes.slice())},
            delete: async (path: string) => {files.delete(path)},
            list: async (folder: string) => Array.from(files.keys())
                .filter(path => path.startsWith(`${folder}/`))
                .map(path => ({name: path.substring(folder.length + 1), kind: "file"}))
        }
    }
}))

import {PluginPackages} from "../plugins/PluginPackages"
import {PluginStorage} from "../plugins/PluginStorage"
import {PluginTravel} from "../plugins/PluginTravel"
import {effectPlugin} from "../plugins/PluginArchives.test-helper"

const Width = {10: {type: "float32", name: "width", value: 0.5, constraints: "unipolar", unit: "%"}}
const Depth = {...Width, 11: {type: "float32", name: "depth", value: 0.25, constraints: "unipolar", unit: "%"}}
const Id = "acme.versions"
const Plain = `${Id}:DeviceBox`
const [older, newer] = [effectPlugin(Id, "1.0.0", Width), effectPlugin(Id, "2.0.0", Depth)]

const projectWith = (...boxTypes: ReadonlyArray<string>) => {
    const skeleton = ProjectSkeleton.empty({createDefaultUser: true, createOutputMaximizer: false})
    const {boxGraph, mandatoryBoxes: {primaryAudioUnitBox}} = skeleton
    boxGraph.beginTransaction()
    const devices = boxTypes.map((boxType, index) =>
        PluginDevices.createStockEffect(boxGraph, boxType, primaryAudioUnitBox.audioEffects, index, `Device ${index}`, {}))
    boxGraph.endTransaction()
    return {boxGraph, devices}
}

const width = (box: SchemaBox) => asInstanceOf(box.field("width").unwrap("width"), Float32Field)

// the bytes as openDAW wrote them before the names had a build
const unversioned = (graph: BoxGraph): ArrayBuffer => {
    const json = JSON.stringify(graph.toJSON())
    const registered = new BoxGraph<BoxIO.TypeMap>(Option.wrap(BoxIO.create))
    registered.fromJSON(JSON.parse(json), false)
    const bytes = new Uint8Array(ProjectSkeleton.encode(registered))
    const build = registered.boxes().map(({name}) => PluginBoxNames.buildOf(name)).find(entry => entry.nonEmpty())?.unwrap("build") ?? ""
    return stripNames(bytes, build)
}

const stripNames = (project: Uint8Array, build: string): ArrayBuffer => {
    const view = new DataView(project.buffer, project.byteOffset, project.byteLength)
    const parts: Array<Uint8Array> = []
    const int = (value: number) => {
        const bytes = new Uint8Array(4)
        new DataView(bytes.buffer).setInt32(0, value)
        return bytes
    }
    const count = view.getInt32(12)
    const walk = (index: number, offset: number): void => {
        if (index === count) {return}
        const length = view.getInt32(offset)
        const record = project.slice(offset + 4, offset + 4 + length)
        const recordView = new DataView(record.buffer)
        const nameLength = recordView.getInt32(4)
        const units = Array.from({length: nameLength}, (_, at) => String.fromCharCode(recordView.getUint16(8 + at * 2))).join("")
        const name = units.replace(`:${build}`, "")
        const encoded = new Uint8Array(name.length * 2)
        Array.from(name).forEach((char, at) => new DataView(encoded.buffer).setUint16(at * 2, char.charCodeAt(0)))
        const changed = [record.slice(0, 4), int(name.length), encoded, record.slice(8 + nameLength * 2)]
        parts.push(int(changed.reduce((sum, part) => sum + part.length, 0)), ...changed)
        walk(index + 1, offset + 4 + length)
    }
    walk(0, 16)
    const body = parts.reduce((sum, part) => sum + part.length, 4)
    const out = new Uint8Array(12 + body)
    out.set(project.slice(0, 8), 0)
    out.set(int(body), 8)
    out.set(int(count), 12)
    parts.reduce((offset, part) => {
        out.set(part, offset)
        return offset + part.length
    }, 16)
    return out.buffer
}

describe("plugin versions in a project", () => {
    const names = {older: "", newer: ""}
    beforeAll(async () => {
        names.older = PluginBoxNames.join(Plain, await PluginPackages.buildOf(older))
        names.newer = PluginBoxNames.join(Plain, await PluginPackages.buildOf(newer))
        await PluginStorage.install(older)
        await PluginStorage.install(newer)
        // as the studio does
        PluginResolver.install(PluginTravel.load, true)
    })

    it("holds two versions with their own fields, saved and loaded", () => {
        const {boxGraph, devices: [first, second]} = projectWith(names.older, names.newer)
        boxGraph.beginTransaction()
        width(first).setValue(0.75)
        boxGraph.endTransaction()
        const loaded = ProjectSkeleton.decode(ProjectSkeleton.encode(boxGraph)).boxGraph
        const [a, b] = [first, second].map(({address: {uuid}}) => asInstanceOf(loaded.findBox(uuid).unwrap("box"), SchemaBox))
        expect([a.name, b.name]).toEqual([names.older, names.newer])
        expect(a.field("depth").isEmpty()).toBe(true)
        expect(b.field("depth").nonEmpty()).toBe(true)
        expect(width(a).getValue()).toBe(0.75)
        expect(PluginTravel.versionsUsedBy(loaded.boxes().map(box => box.name))).toHaveLength(2)
    })

    it("creates a device of the version its name is bound to when the name has no build", () =>
        expect(projectWith(Plain).devices[0].name).toBe(names.older))

    it("opens a project from before versions with the recorded one, ids and values as they were", () => {
        const {boxGraph, devices: [device]} = projectWith(names.older)
        boxGraph.beginTransaction()
        width(device).setValue(0.125)
        boxGraph.endTransaction()
        const bytes = unversioned(boxGraph)
        expect(PluginResolver.versioned(ProjectSkeleton.graphChunk(bytes), new Map())).toHaveProperty("byteLength")
        const loaded = ProjectSkeleton.decode(bytes).boxGraph
        const box = asInstanceOf(loaded.findBox(device.address.uuid).unwrap("device"), SchemaBox)
        expect(box.name).toBe(names.older)
        expect(width(box).getValue()).toBe(0.125)
        expect(loaded.checksum()).toEqual(boxGraph.checksum())
    })

    it("opens it with the version it travelled with", async () => {
        const bytes = unversioned(projectWith(names.older).boxGraph)
        const bindings = await PluginTravel.bindingsOf([newer])
        const loaded = ProjectSkeleton.decode(ProjectSkeleton.versioned(bytes, bindings)).boxGraph
        expect(loaded.boxes().some(({name}) => name === names.newer)).toBe(true)
        expect(PluginBindings.versioned(Plain)).toBe(names.older)
    })

    it("leaves the bytes of a project without such names untouched", () => {
        const bytes = ProjectSkeleton.encode(projectWith(names.newer).boxGraph)
        expect(ProjectSkeleton.versioned(bytes, PluginBindings.all())).toBe(bytes)
    })

    it("keeps the data of a version that is nowhere to be found", async () => {
        const unknown = PluginBoxNames.join(Plain, UUID.toString(UUID.generate()))
        const bytes = new Uint8Array(ProjectSkeleton.encode(projectWith(names.older).boxGraph))
        const renamed = ProjectSkeleton.versioned(unversioned(ProjectSkeleton.decode(bytes.buffer).boxGraph),
            new Map([[Id, PluginBoxNames.buildOf(unknown).unwrap("unknown")]]))
        const missing = await PluginResolver.resolve(ProjectSkeleton.graphChunk(renamed), PluginTravel.load)
        expect(missing.map(({boxType}) => boxType)).toEqual([unknown])
        const loaded = ProjectSkeleton.decode(renamed).boxGraph
        const recordsOf = (project: ArrayBufferLike) => GraphBytes.entries(ProjectSkeleton.graphChunk(project))
            .map(({name, uuid, fieldBytes}) => `${UUID.toString(uuid)} ${name} ${fieldBytes.join()}`).sort()
        expect(recordsOf(ProjectSkeleton.encode(loaded))).toEqual(recordsOf(renamed))
    })
})
