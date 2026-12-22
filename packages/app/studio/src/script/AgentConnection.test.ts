import {afterEach, beforeAll, beforeEach, describe, expect, it, vi} from "vitest"
import {Option, RuntimeNotifier} from "@opendaw/lib-std"
import type {StudioService} from "@/service/StudioService"

vi.mock("@/script/StudioScriptHost", () => ({StudioScriptHost: {}}))
vi.mock("@/script/AgentTask", () => ({AgentTask: {}}))
vi.mock("@/script/AgentTaskDialog", () => ({AgentTaskDialog: {}}))
vi.mock("@/history/ProjectHistory", () => ({ProjectHistory: {}}))
vi.mock("@/community/CommunityConnection", () => ({CommunityConnection: {current: Option.None}}))

class FakeSocket {
    static readonly OPEN = 1
    static readonly all: Array<FakeSocket> = []

    readonly sent: Array<string> = []
    onopen: () => void = () => {}
    onclose: () => void = () => {}
    onmessage: (event: { data: string }) => void = () => {}

    constructor(readonly url: string) {FakeSocket.all.push(this)}

    send(data: string): void {this.sent.push(data)}
    close(): void {}
}

describe("AgentConnection", () => {
    const messages: Array<string> = []
    const load = async () => (await import("./AgentConnection")).AgentConnection
    const create = async () => new (await load())({} as unknown as StudioService)
    const latest = () => FakeSocket.all[FakeSocket.all.length - 1]

    beforeAll(() => {
        vi.stubGlobal("WebSocket", FakeSocket)
        vi.stubGlobal("window", globalThis)
        RuntimeNotifier.install({
            info: () => Promise.resolve(),
            approve: () => Promise.resolve(true),
            progress: () => ({message: "", terminate: () => {}}),
            notify: ({message}) => messages.push(message)
        })
    })

    beforeEach(async () => {
        await load()
        vi.useFakeTimers()
        messages.length = 0
        FakeSocket.all.length = 0
    })

    afterEach(() => {vi.useRealTimers()})

    it.each(["server", "local"] as const)("gives up on %s with a reason and stops trying", async mode => {
        const {ConnectMillis, ServerUnreachable, LocalUnreachable} = await load()
        const connection = await create()
        connection.connect(mode)
        latest().onclose()
        vi.advanceTimersByTime(ConnectMillis - 1)
        expect(connection.state.getValue()).toBe("waiting")
        expect(messages).toEqual([])
        vi.advanceTimersByTime(1)
        expect(connection.state.getValue()).toBe("off")
        expect(messages).toEqual([mode === "server" ? ServerUnreachable : LocalUnreachable])
        const attempts = FakeSocket.all.length
        vi.advanceTimersByTime(60_000)
        expect(FakeSocket.all).toHaveLength(attempts)
        expect(messages).toHaveLength(1)
    })

    it("connects when the relay appears within the time", async () => {
        const {RetryMillis} = await load()
        const connection = await create()
        connection.connect("local")
        latest().onclose()
        vi.advanceTimersByTime(RetryMillis)
        latest().onopen()
        vi.advanceTimersByTime(60_000)
        expect(connection.state.getValue()).toBe("connected")
        expect(messages).toEqual([])
    })

    it("counts the server as connected once it answers with a token", async () => {
        const connection = await create()
        connection.connect("server")
        latest().onopen()
        expect(connection.state.getValue()).toBe("waiting")
        latest().onmessage({data: JSON.stringify({type: "token", token: "test", expires: 1})})
        vi.advanceTimersByTime(60_000)
        expect(connection.state.getValue()).toBe("connected")
        expect(messages).toEqual([])
    })

    it("keeps reconnecting after a working connection dropped", async () => {
        const connection = await create()
        connection.connect("local")
        latest().onopen()
        latest().onclose()
        vi.advanceTimersByTime(60_000)
        expect(connection.state.getValue()).toBe("waiting")
        expect(FakeSocket.all.length).toBeGreaterThan(1)
        expect(messages).toEqual([])
    })

    it("tells that connecting was cancelled, once", async () => {
        const connection = await create()
        connection.connect("local")
        connection.disconnect()
        connection.disconnect()
        vi.advanceTimersByTime(60_000)
        expect(connection.state.getValue()).toBe("off")
        expect(messages).toEqual(["Connecting to the agent cancelled"])
    })

    it("tells that the agent was disconnected", async () => {
        const connection = await create()
        connection.connect("local")
        latest().onopen()
        connection.disconnect()
        expect(messages).toEqual(["Agent disconnected"])
    })

    it("starts the time again on a second connect, without a message", async () => {
        const {ConnectMillis} = await load()
        const connection = await create()
        connection.connect("server")
        vi.advanceTimersByTime(ConnectMillis - 1)
        connection.connect("local")
        vi.advanceTimersByTime(ConnectMillis - 1)
        expect(connection.state.getValue()).toBe("waiting")
        expect(messages).toEqual([])
    })
})
