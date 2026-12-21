import {afterEach, describe, expect, it, vi} from "vitest"
import {Errors} from "@opendaw/lib-std"
import {CommunityBackupHandler} from "@/community/CommunityBackupHandler"

const connection = {token: "t0ken", apiBase: "https://localhost:8090", handle: "ada"}

type Call = { url: URL, method: string, authorization: string, bytes: number }

// the community's backup routes in short: files by path, chunks joined on commit
const fakeCommunity = () => {
    const files = new Map<string, Uint8Array>()
    const chunks = new Map<string, Uint8Array>()
    const calls: Array<Call> = []
    const json = (body: unknown, status: number = 200) => new Response(JSON.stringify(body), {status})
    vi.stubGlobal("fetch", async (input: string, init: RequestInit) => {
        const url = new URL(input)
        const body = init.body instanceof ArrayBuffer ? new Uint8Array(init.body) : new Uint8Array(0)
        const headers = init.headers as Record<string, string>
        calls.push({url, method: init.method ?? "GET", authorization: headers.Authorization, bytes: body.length})
        const action = url.pathname.replace("/api/backup/", "")
        const path = url.searchParams.get("path") ?? ""
        switch (action) {
            case "alive":
                return json({version: 1})
            case "upload":
                if (path === "full") {return json({error: "Your space on the community is full."}, 507)}
                files.set(path, body)
                return json({})
            case "chunk":
                chunks.set(url.searchParams.get("index")!, body)
                return json({})
            case "commit": {
                const count = Number(url.searchParams.get("count"))
                const parts = Array.from({length: count}, (_, index) => chunks.get(String(index))!)
                const joined = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0))
                parts.reduce((offset, part) => (joined.set(part, offset), offset + part.length), 0)
                files.set(path, joined)
                return json({})
            }
            case "download":
                return files.has(path)
                    ? new Response(files.get(path)!.slice().buffer as ArrayBuffer)
                    : json({error: "This file is missing from your backup."}, 404)
            case "list":
                return json({names: Array.from(files.keys())})
        }
        return json({error: "?"}, 400)
    })
    return {files, calls}
}

afterEach(() => vi.unstubAllGlobals())

describe("CommunityBackupHandler", () => {
    it("sends the connection's token and keeps small and chunked files", async () => {
        const {files, calls} = fakeCommunity()
        const handler = new CommunityBackupHandler(connection)
        await handler.alive()
        await handler.upload("projects/index.json", new Uint8Array([1, 2, 3]).buffer)
        const large = new Uint8Array(CommunityBackupHandler.ChunkSize * 2 + 7).map((_, index) => index & 0xff)
        const progress: Array<number> = []
        await handler.upload("samples/a.wav", large.buffer, value => progress.push(value))
        expect(files.get("samples/a.wav")).toEqual(large)
        expect(calls.filter(call => call.url.pathname.endsWith("/chunk"))).toHaveLength(3)
        expect(progress.at(-1)).toBe(1.0)
        expect(calls.every(call => call.authorization === "Bearer t0ken")).toBe(true)
        expect(new Uint8Array(await handler.download("projects/index.json"))).toEqual(new Uint8Array([1, 2, 3]))
    })

    it("answers a missing file as not found and shows the community's own words", async () => {
        fakeCommunity()
        const handler = new CommunityBackupHandler(connection)
        await expect(handler.download("nope")).rejects.toBeInstanceOf(Errors.FileNotFound)
        await expect(handler.upload("full", new Uint8Array(4).buffer)).rejects.toThrow("Your space on the community is full.")
    })
})
