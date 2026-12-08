// @vitest-environment node
// One way to run a plugin (plans/opendaw-plugin-fold.md, step 7): from its unpacked files or from its .odplug, the
// files are the same bytes and the schema is the catalogue's.
import {readFileSync} from "node:fs"
import * as path from "node:path"
import {describe, expect, it} from "vitest"
import {isDefined} from "@opendaw/lib-std"
import {SchemaRegistry} from "@opendaw/lib-box"
import {PluginCatalogue} from "@opendaw/studio-adapters"
import {gunzipSync, gzipSync} from "node:zlib"
import {PluginPackages} from "./PluginPackages"
import {TarArchives} from "./TarArchives"

const STOCK = path.resolve(__dirname, "../../../stock-plugins")
const FOLD_ODPLUG = path.join(STOCK, "dist/odplug/opendaw.fold-1.0.0.odplug")
const FOLD_BUILT = path.join(STOCK, "dist/plugins/opendaw.fold")
const FOLD_SOURCE = path.resolve(STOCK, "../../../crates/stock-devices/device-fold")

type PackedFile = { readonly path: string, readonly bytes: Uint8Array }

// a .tar.gz as @opendaw/stock-plugins packs one (its scripts/pack.ts lies outside this package)
const archive = (files: ReadonlyArray<PackedFile>): Uint8Array => {
    const blocks = files.flatMap(({path: name, bytes}) => {
        const header = new Uint8Array(512)
        const ascii = (offset: number, text: string) => header.set(new TextEncoder().encode(text), offset)
        ascii(0, name)
        ascii(124, `${bytes.length.toString(8).padStart(11, "0")}\0`)
        ascii(148, " ".repeat(8))
        ascii(156, "0")
        ascii(257, "ustar\u000000")
        ascii(148, `${header.reduce((sum, byte) => sum + byte, 0).toString(8).padStart(6, "0")}\0 `)
        const data = new Uint8Array(Math.ceil(bytes.length / 512) * 512)
        data.set(bytes)
        return [header, data]
    })
    const tar = new Uint8Array(blocks.reduce((sum, block) => sum + block.length, 1024))
    blocks.reduce((offset, block) => {
        tar.set(block, offset)
        return offset + block.length
    }, 0)
    return new Uint8Array(gzipSync(tar))
}

const bufferOf = (bytes: Uint8Array): ArrayBuffer => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer
const fetchBytes = async (url: string): Promise<Uint8Array> => new Uint8Array(await (await fetch(url)).arrayBuffer())
const encode = (value: unknown): Uint8Array => new TextEncoder().encode(JSON.stringify(value))

const TOY = {
    id: "acme.toy", key: "Toy", version: "1.0.0", kind: "audio-effect", name: "Toy", icon: "Flask", brief: "b",
    description: "d", manual: "m", tags: ["test"], boxType: "acme.toy:ToyDeviceBox", module: "dsp.wasm"
}
const TOY_SCHEMA = {
    type: "box",
    class: {
        name: "acme.toy:ToyDeviceBox", fields: {
            1: {type: "pointer", name: "host", pointerType: "AudioEffectHost", mandatory: true},
            2: {type: "int32", name: "index", constraints: "index", unit: ""},
            3: {type: "string", name: "label"},
            4: {type: "boolean", name: "enabled", value: true},
            5: {type: "boolean", name: "minimized", value: false}
        }
    },
    tags: {type: "device", "device-type": "audio-effect"}
}
const toy = (manifest: unknown, schema: unknown = [TOY_SCHEMA], extra: ReadonlyArray<PackedFile> = []): ArrayBuffer => bufferOf(archive([
    {path: "plugin.json", bytes: encode(manifest)}, {path: "schema.json", bytes: encode(schema)},
    {path: "dsp.wasm", bytes: new Uint8Array([0, 97, 115, 109])}, ...extra
]))

// every stock plugin with a schema serves its module unpacked from the test base
const servedModules = (): Record<string, string> => Object.fromEntries(PluginCatalogue.stock
    .filter(({schema}) => isDefined(schema))
    .map(({id, boxType, module}) => [boxType, `https://studio.test/plugins/${id}/${module}`]))

describe("PluginPackages", () => {
    it("runs Fold unpacked from the served base, by id and by box type", async () => {
        expect(PluginPackages.byId("opendaw.fold").isEmpty()).toBe(true)
        expect(PluginPackages.moduleUrl("FoldDeviceBox")).toBeNull()
        expect(PluginPackages.moduleUrls()).toEqual({})
        await PluginPackages.serve("https://studio.test/plugins/")
        const fold = PluginPackages.byId("opendaw.fold").unwrap("fold")
        expect(fold.source).toBe("unpacked")
        expect(fold.url("editor.js")).toBe("https://studio.test/plugins/opendaw.fold/editor.js")
        expect(PluginPackages.moduleUrl("FoldDeviceBox")).toBe("https://studio.test/plugins/opendaw.fold/device_fold.wasm")
        expect(PluginPackages.moduleUrls()).toEqual(servedModules())
        expect(PluginPackages.byId("acme.none").isEmpty()).toBe(true)
        expect(PluginPackages.moduleUrl("TapeDeviceBox")).toBeNull()
    })
    it("runs Fold from its .odplug: the same files, the same manifest and schema as the catalogue", async () => {
        await expect(PluginPackages.install(bufferOf(readFileSync(FOLD_ODPLUG)))).rejects.toThrow(/stock plugin and cannot be replaced/)
        const fold = await PluginPackages.install(bufferOf(readFileSync(FOLD_ODPLUG)), true)
        expect(fold.source).toBe("packed")
        const {schema, ...manifest} = fold.manifest
        const {schema: copy, ...stock} = PluginCatalogue.byBoxType("FoldDeviceBox").unwrap("fold")
        expect(JSON.stringify(schema)).toBe(JSON.stringify(copy))
        expect(manifest).toEqual({...stock, workers: []})
        expect(PluginPackages.byId("opendaw.fold").unwrap("fold")).toBe(fold)
        expect(PluginPackages.byBoxType("FoldDeviceBox").unwrap("fold")).toBe(fold)
        const moduleUrl = PluginPackages.moduleUrl("FoldDeviceBox") ?? ""
        expect(moduleUrl.startsWith("blob:")).toBe(true)
        expect(PluginPackages.moduleUrls()).toEqual({...servedModules(), FoldDeviceBox: moduleUrl})
        for (const file of ["device_fold.wasm", "editor.js", "types.d.ts"]) {
            expect(Buffer.from(await fetchBytes(fold.url(file))).equals(readFileSync(path.join(FOLD_BUILT, file))), file).toBe(true)
        }
        expect(Buffer.from(await fetchBytes(fold.url("schema.json"))).equals(readFileSync(path.join(FOLD_SOURCE, "schema.json")))).toBe(true)
        expect(() => fold.url("nothing.js")).toThrow(/opendaw.fold: nothing.js is not in the plugin/)
    })
    it("runs a plugin the catalogue does not know, its editor and editor workers included", async () => {
        const lane = {type: "box", class: {name: "acme.toy:LaneBox", fields: {1: {type: "pointer", name: "device", pointerType: "MIDIEffectHost", mandatory: true}}}}
        const plugin = await PluginPackages.install(toy({...TOY, editor: "editor.js", editorWorkers: ["loader.wasm"]}, [lane, TOY_SCHEMA], [
            {path: "editor.js", bytes: new TextEncoder().encode("export default () => null")},
            {path: "loader.wasm", bytes: new Uint8Array([1])}
        ]))
        expect(plugin.manifest.editor).toBe("editor.js")
        expect(plugin.manifest.migrate).toBeUndefined()
        expect(plugin.manifest.editorWorkers).toEqual(["loader.wasm"])
        expect(plugin.manifest.schema?.class.fields[1]).toEqual({type: "pointer", name: "host", pointerType: expect.any(Number), mandatory: true})
        expect(plugin.manifest.boxes?.map(box => box.class.name)).toEqual(["acme.toy:LaneBox"])
        expect(SchemaRegistry.find("acme.toy:LaneBox").nonEmpty()).toBe(true)
        expect(PluginPackages.byBoxName("acme.toy:LaneBox").unwrap("lane").manifest.id).toBe("acme.toy")
        expect(PluginPackages.byBoxName("acme.toy:ToyDeviceBox").unwrap("device")).toBe(plugin)
        expect(PluginPackages.byBoxName("WaveshaperDeviceBox").unwrap("waveshaper").source).toBe("unpacked")
        expect(PluginPackages.byBoxName("acme.none:Box").isEmpty()).toBe(true)
        expect(PluginPackages.moduleUrl("acme.toy:ToyDeviceBox")).toBe(plugin.url("dsp.wasm"))
        expect(Object.keys(PluginPackages.moduleUrls()).sort()).toEqual([...Object.keys(servedModules()), "acme.toy:ToyDeviceBox"].sort())
        expect((await (await fetch(plugin.url("editor.js"))).blob()).type).toBe("text/javascript")
        const bare = await PluginPackages.install(toy({...TOY, tags: undefined}))
        expect(bare.manifest.tags).toEqual([])
        expect(bare.manifest.editor).toBeUndefined()
        expect(bare.manifest.script).toBeUndefined()
        await expect(PluginPackages.install(toy({...TOY, script: "script.js"}))).rejects.toThrow(/script.js is not in the plugin/)
        await expect(PluginPackages.install(toy({...TOY, workers: ["loader.wasm"]}))).rejects.toThrow(/loader.wasm is not in the plugin/)
        const working = await PluginPackages.install(toy({...TOY, workers: ["loader.wasm"]}, [TOY_SCHEMA],
            [{path: "loader.wasm", bytes: new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0])}]))
        expect(PluginPackages.workerUrl(working.manifest.boxType, 0)).toBe(working.url("loader.wasm"))
        await expect(PluginPackages.install(toy({...TOY, accepts: ["soundfont"], import: "import.js"}))).rejects.toThrow(/import.js is not in the plugin/)
        await expect(PluginPackages.install(toy({...TOY, migrate: "migrate.js"}))).rejects.toThrow(/migrate.js is not in the plugin/)
        const migrating = await PluginPackages.install(toy({...TOY, migrate: "migrate.js"}, [TOY_SCHEMA],
            [{path: "migrate.js", bytes: new TextEncoder().encode("export default () => {}")}]))
        expect(migrating.manifest.migrate).toBe("migrate.js")
        const keyed = await PluginPackages.install(toy({...TOY, shortcuts: {"delete-lane": {code: "DeleteAction", description: "Delete", shift: true}}}))
        expect(keyed.manifest.shortcuts).toEqual({"delete-lane": {code: "DeleteAction", description: "Delete", ctrl: undefined, shift: true, alt: undefined}})
        await expect(PluginPackages.install(toy({...TOY, shortcuts: []}))).rejects.toThrow(/'shortcuts' must map ids/)
        await expect(PluginPackages.install(toy({...TOY, boxType: "ReverbDeviceBox"},
            [{...TOY_SCHEMA, class: {...TOY_SCHEMA.class, name: "ReverbDeviceBox"}}]))).rejects.toThrow(/must start with 'acme.toy:'/)
        await expect(PluginPackages.install(toy({...TOY, id: "__proto__"}))).rejects.toThrow(/is no plugin id/)
        const truncated = gunzipSync(archive([{path: "plugin.json", bytes: new TextEncoder().encode("{}")}])).slice(0, 513)
        expect(() => TarArchives.untar(truncated)).toThrow(/malformed tar header/)
        await expect(PluginPackages.install(toy({...TOY, shortcuts: {x: {code: "KeyA"}}}))).rejects.toThrow(/needs a code and a description/)
        const created = await PluginPackages.install(toy({...TOY, create: {depth: 0.75, seed: {type: "random", min: 0, max: 9},
                reset: {type: "init", value: true}, groove: {type: "refer", target: "groove"}}}))
        expect(created.manifest.create).toEqual({depth: 0.75, seed: {type: "random", min: 0, max: 9},
            reset: {type: "init", value: true}, groove: {type: "refer", target: "groove"}})
        await expect(PluginPackages.install(toy({...TOY, create: [1]}))).rejects.toThrow(/'create' must map field paths/)
        await expect(PluginPackages.install(toy({...TOY, create: {seed: {type: "random", min: 0}}}))).rejects.toThrow(/needs a number 'max'/)
        await expect(PluginPackages.install(toy({...TOY, create: {seed: {type: "later"}}}))).rejects.toThrow(/is no value, init, random or refer/)
        await expect(PluginPackages.install(toy({...TOY, shortcuts: {x: {code: "KeyA", description: "x", alt: 1}}}))).rejects.toThrow(/'alt' must be true or false/)
    })
    it("refuses a plugin that is incomplete or does not match the catalogue", async () => {
        await expect(PluginPackages.install(bufferOf(archive([{path: "plugin.json", bytes: encode(TOY)}]))))
            .rejects.toThrow(/The plugin has no schema.json/)
        await expect(PluginPackages.install(toy({...TOY, id: 7}))).rejects.toThrow(/'id' must be a string/)
        await expect(PluginPackages.install(toy({...TOY, kind: "utility"}))).rejects.toThrow(/'kind' must be/)
        await expect(PluginPackages.install(toy({...TOY, tags: "test"}))).rejects.toThrow(/'tags' must be a list/)
        await expect(PluginPackages.install(toy({...TOY, editorWorkers: [1]}))).rejects.toThrow(/'editorWorkers' must be a list/)
        await expect(PluginPackages.install(toy(TOY, [{class: {name: "Other", fields: {}}}])))
            .rejects.toThrow(/schema.json declares no 'acme.toy:ToyDeviceBox', the box type plugin.json names/)
        await expect(PluginPackages.install(toy(TOY, [{fields: {}}]))).rejects.toThrow(/declares no 'acme.toy:ToyDeviceBox'/)
        await expect(PluginPackages.install(toy(TOY, TOY_SCHEMA))).rejects.toThrow(/schema.json must be a list of box schemas/)
        await expect(PluginPackages.install(toy(TOY, []))).rejects.toThrow(/schema.json must be a list of box schemas/)
        await expect(PluginPackages.install(toy({...TOY, boxType: 3}))).rejects.toThrow(/'boxType' must be a string/)
        await expect(PluginPackages.install(toy({...TOY, editor: "editor.js"}))).rejects.toThrow(/editor.js is not in the plugin/)
        await expect(PluginPackages.install(toy({...TOY, id: "opendaw.fold", boxType: "FoldDeviceBox"},
            [{...TOY_SCHEMA, class: {...TOY_SCHEMA.class, name: "FoldDeviceBox"}}]), true))
            .rejects.toThrow(/opendaw.fold 1.0.0: its schema differs from the one of the served catalogue/)
    })
})

describe("TarArchives", () => {
    it("reads GNU long names and prefixed names, skips other entries and refuses a broken header", () => {
        const header = (name: string, size: number, type: string, prefix: string = ""): Uint8Array => {
            const block = new Uint8Array(512)
            block.set(new TextEncoder().encode(name), 0)
            block.set(new TextEncoder().encode(`${size.toString(8).padStart(11, "0")}\0`), 124)
            block.set(new TextEncoder().encode(type), 156)
            block.set(new TextEncoder().encode(prefix), 345)
            return block
        }
        const data = (text: string): Uint8Array => {
            const block = new Uint8Array(512)
            block.set(new TextEncoder().encode(text))
            return block
        }
        const long = "d/".repeat(60) + "file.txt"
        const tar = new Uint8Array([
            ...header("././@LongLink", long.length, "L"), ...data(long), ...header("ignored", 1, "0"), ...data("a"),
            ...header("dir", 0, "5"), ...header("b.txt", 1, "\0", "sub"), ...data("b"), ...new Uint8Array(1024)
        ])
        expect(TarArchives.untar(tar).map(({path}) => path)).toEqual([long, "sub/b.txt"])
        const broken = header("x", 0, "0")
        broken.set(new TextEncoder().encode("zz"), 124)
        expect(() => TarArchives.untar(new Uint8Array([...broken, ...new Uint8Array(1024)]))).toThrow(/malformed tar header/)
        const twice = new Uint8Array([...tar.subarray(0, tar.length - 1024), ...tar.subarray(0, tar.length - 1024), ...new Uint8Array(1024)])
        expect(() => TarArchives.untar(twice)).toThrow(/holds .* twice/)
    })
})
