import {afterEach, beforeEach, describe, expect, it, vi} from "vitest"
import {RuntimeNotifier} from "@opendaw/lib-std"
import {CommunityConnect} from "./CommunityConnect"
import {CommunityConnection} from "./CommunityConnection"

// CommunityConnection keeps the connection in the browser's storage and listens for other tabs
vi.hoisted(() => {
    if (Reflect.get(globalThis, "AudioWorkletNode") === undefined) {Reflect.set(globalThis, "AudioWorkletNode", class {})}
    const kept = new Map<string, string>()
    Reflect.set(globalThis, "window", globalThis)
    Reflect.set(globalThis, "addEventListener", () => {})
    Reflect.set(globalThis, "localStorage", {
        getItem: (key: string) => kept.get(key) ?? null,
        setItem: (key: string, value: string) => {kept.set(key, value)},
        removeItem: (key: string) => {kept.delete(key)}
    })
})

const Origin = "https://opendaw.community"
const Code = "abcdefghijklmnopqrstuvwxyz"
const requests: Array<string> = []

describe("CommunityConnect", () => {
    beforeEach(() => {
        requests.length = 0
        CommunityConnection.disconnect()
        vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
            const authorization = new Headers(init?.headers).get("Authorization")
            requests.push(`${init?.method ?? "GET"} ${String(input)}${authorization === null ? "" : ` ${authorization}`}`)
            return String(input).endsWith("/connect")
                ? Response.json({token: "t0ken", handle: "ada"}, {status: 201}) : Response.json({ok: true})
        })
    })
    afterEach(() => {
        vi.restoreAllMocks()
        vi.unstubAllGlobals()
        CommunityConnection.disconnect()
    })

    it("names the account and answers the connection once it is approved", async () => {
        const approve = vi.spyOn(RuntimeNotifier, "approve").mockResolvedValue(true)
        const connection = await CommunityConnect.run(Origin, Code)
        expect(connection.unwrapOrNull()).toEqual({token: "t0ken", apiBase: Origin, handle: "ada"})
        expect(approve.mock.calls[0][0].message).toContain("@ada")
        expect(approve.mock.calls[0][0].message).not.toContain("replaces")
        expect(requests).toEqual([`POST ${Origin}/api/publish/connect`])
    })
    it("refused: keeps the connection it had and ends the new one on the community", async () => {
        CommunityConnection.store({token: "mine", apiBase: Origin, handle: "grace"})
        const approve = vi.spyOn(RuntimeNotifier, "approve").mockResolvedValue(false)
        expect((await CommunityConnect.run(Origin, Code)).isEmpty()).toBe(true)
        expect(approve.mock.calls[0][0].message).toContain("replaces the connection to @grace")
        expect(CommunityConnection.current.unwrap().handle).toBe("grace")
        expect(requests).toEqual([`POST ${Origin}/api/publish/connect`, `DELETE ${Origin}/api/publish/token Bearer t0ken`])
    })
})
