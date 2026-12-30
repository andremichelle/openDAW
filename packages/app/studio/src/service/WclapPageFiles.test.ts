import {readFileSync} from "node:fs"
import {fileURLToPath} from "node:url"
import {afterEach, describe, expect, it} from "vitest"
import {isDefined, Nullable, Procedure} from "@opendaw/lib-std"
import {WclapBundle} from "@opendaw/studio-adapters"
import {WclapPageFiles} from "./WclapPageFiles"

// Live error 1458: opening a plugin window cloned every file of the bundle into the page (89 MB for Surge XT)
// and ran out of memory. The page gets Blobs, a clone of a Blob carries a reference and no bytes.
const html = readFileSync(fileURLToPath(new URL("../../public/wclap-frame.html", import.meta.url)), "utf8")
const script = html.substring(html.indexOf("<script>") + "<script>".length, html.lastIndexOf("</script>"))

type Resource = { bytes: BodyInit, type: string }

const encode = (text: string): Uint8Array<ArrayBuffer> => new Uint8Array(new TextEncoder().encode(text))

const bundle: WclapBundle = {
    files: [
        {path: "module.wasm", bytes: new Uint8Array([0x00, 0x61, 0x73, 0x6D, 1, 2, 3])},
        {path: "ui/index.html", bytes: encode("<p>page</p>")},
        {path: "ui/Bright Ambience.srgfx", bytes: encode("preset")},
        {path: "ui/empty.txt", bytes: new Uint8Array(0)}
    ]
}

describe("WclapPageFiles", () => {
    const ports: Array<MessagePort> = []
    afterEach(() => ports.splice(0).forEach(port => port.close()))

    // runs the script of wclap-frame.html against a minimal page, answers how the service worker asks for a file
    const openFrame = async (files: ReadonlyArray<object>): Promise<(path: string) => Promise<Nullable<Resource>>> => {
        const listeners: { resource?: Procedure<object> } = {}
        const studio = Promise.withResolvers<MessagePort>()
        const opened = Promise.withResolvers<void>()
        const window = {
            addEventListener: () => {},
            parent: {postMessage: (_message: unknown, _origin: string, [port]: Array<MessagePort>) => studio.resolve(port)}
        }
        const document = {
            documentElement: {style: {}},
            body: {style: {}, replaceChildren: () => opened.resolve()},
            createElement: () => ({addEventListener: () => {}})
        }
        const navigator = {
            serviceWorker: {
                register: async () => ({active: {state: "activated", postMessage: () => {}}}),
                addEventListener: (_type: string, listener: Procedure<object>) => {listeners.resource = listener}
            }
        }
        new Function("window", "document", "navigator", script)(window, document, navigator)
        const port = await studio.promise
        ports.push(port)
        port.postMessage({type: "wclap-open", uuid: "device", page: "ui/index.html?x=1", files, transparent: false})
        await opened.promise
        return path => new Promise(resolve => {
            const {port1, port2} = new MessageChannel()
            ports.push(port1)
            port1.onmessage = ({data}) => resolve(data)
            listeners.resource?.({data: {type: "wclap-resource", uuid: "device", path}, ports: [port2]})
        })
    }

    const read = async (resource: Nullable<Resource>): Promise<Uint8Array> => {
        if (!isDefined(resource)) {throw new Error("not found")}
        return new Uint8Array(await new Response(resource.bytes).arrayBuffer())
    }

    it("hands over no bytes, only Blobs", () => {
        const files = WclapPageFiles.of(bundle)
        expect(files.map(({path}) => path)).toEqual(bundle.files.map(({path}) => path))
        files.forEach(entry => Object.values(entry).forEach(value =>
            expect(typeof value === "string" || value instanceof Blob).toBe(true)))
    })
    it("keeps the content of every file", async () => {
        for (const [index, {file}] of WclapPageFiles.of(bundle).entries()) {
            expect(new Uint8Array(await file.arrayBuffer())).toEqual(bundle.files[index].bytes)
        }
    })
    it("shares the Blobs between the windows of one bundle", () => {
        expect(WclapPageFiles.of(bundle)).toBe(WclapPageFiles.of(bundle))
        expect(WclapPageFiles.of({files: bundle.files})).not.toBe(WclapPageFiles.of(bundle))
    })
    it("leaves the bundle usable for the engine", () => {
        WclapPageFiles.of(bundle)
        expect(bundle.files[0].bytes.byteLength).toBe(7)
    })
    it("the frame serves each file with its content and type", async () => {
        const ask = await openFrame(WclapPageFiles.of(bundle))
        const wasm = await ask("/module.wasm")
        expect(wasm?.type).toBe("application/wasm")
        expect(await read(wasm)).toEqual(bundle.files[0].bytes)
        const page = await ask("/ui/index.html?x=1")
        expect(page?.type).toBe("text/html")
        expect(await read(page)).toEqual(bundle.files[1].bytes)
        expect((await read(await ask("/ui/empty.txt"))).byteLength).toBe(0)
    })
    it("the frame serves a file repeatedly", async () => {
        const ask = await openFrame(WclapPageFiles.of(bundle))
        await read(await ask("/module.wasm"))
        expect(await read(await ask("/module.wasm"))).toEqual(bundle.files[0].bytes)
    })
    it("the frame resolves encoded names and names relative to the page", async () => {
        const ask = await openFrame(WclapPageFiles.of(bundle))
        expect(await read(await ask("/ui/Bright%20Ambience.srgfx"))).toEqual(bundle.files[2].bytes)
        expect(await read(await ask("/Bright%20Ambience.srgfx"))).toEqual(bundle.files[2].bytes)
    })
    it("the frame answers null for an unknown file", async () => {
        const ask = await openFrame(WclapPageFiles.of(bundle))
        expect(await ask("/ui/missing.png")).toBeNull()
    })
})
