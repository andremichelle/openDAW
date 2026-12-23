import {afterEach, beforeAll, beforeEach, describe, expect, it, vi} from "vitest"
import {Option, RuntimeNotifier} from "@opendaw/lib-std"
import type {StudioService} from "@/service/StudioService"

vi.mock("@/script/StudioScriptHost", () => ({StudioScriptHost: {}}))
const agent = vi.hoisted(() => {
    const share: { isCancelled: () => boolean, finish: (url: string) => void } = {isCancelled: () => false, finish: () => {}}
    const readHistory = (): unknown => ({steps: [], complete: true})
    return {share, readHistory, dialogs: 0, cancel: () => {}}
})
vi.mock("@/script/AgentTask", () => ({AgentTask: class {
    count(): void {}
    finish(): void {}
}}))
vi.mock("@/script/AgentTaskDialog", () => ({AgentTaskDialog: {
    show: (_task: unknown, cancel: () => void) => {
        agent.cancel = cancel
        agent.dialogs++
        return {terminate: () => {agent.dialogs--}}
    }
}}))
vi.mock("@/community/CommunityTutorialShare", () => ({CommunityTutorialShare: {
    parse: (json: unknown) => json,
    share: (_request: unknown, _project: unknown, _connection: unknown, signal: AbortSignal) =>
        new Promise<string>(resolve => {
            agent.share.isCancelled = () => signal.aborted
            agent.share.finish = resolve
        })
}}))
vi.mock("@/history/ProjectHistory", () => ({ProjectHistory: {read: () => agent.readHistory()}}))
vi.mock("@/community/CommunityConnection", () => ({CommunityConnection: {current: Option.wrap({})}}))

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

    it("answers the agent when a tool throws", async () => {
        const connection = new (await load())({optProject: Option.wrap({}), hasProfile: true} as unknown as StudioService)
        connection.connect("local")
        const socket = latest()
        socket.onopen()
        agent.readHistory = () => {throw new Error("Too deep")}
        socket.onmessage({data: JSON.stringify({kind: "tool", id: 7, name: "get_history", arguments: {}})})
        await vi.waitFor(() => expect(socket.sent.at(-1)).toContain("Too deep"))
        expect(JSON.parse(socket.sent.at(-1) ?? "")).toMatchObject({type: "tool-result", id: 7, isError: true})
        connection.disconnect()
    })

    describe("while a tutorial is published", () => {
        const publish = async () => {
            const connection = new (await load())({optProject: Option.wrap({})} as unknown as StudioService)
            connection.connect("local")
            const socket = latest()
            socket.onopen()
            agent.share.finish = () => {}
            const finish = agent.share.finish
            socket.onmessage({data: JSON.stringify({kind: "tool", id: 1, name: "publish_tutorial", arguments: {}})})
            await vi.waitFor(() => expect(agent.share.finish).not.toBe(finish))
            expect(agent.share.isCancelled()).toBe(false)
            return {connection, socket}
        }

        beforeEach(() => {agent.dialogs = 0})

        it("keeps the dialog open for as long as it takes", async () => {
            const {IdleMillis} = await load()
            const {socket} = await publish()
            vi.advanceTimersByTime(IdleMillis * 3)
            expect(agent.dialogs).toBe(1)
            agent.share.finish("https://draft.test/7")
            await vi.waitFor(() => expect(socket.sent.at(-1)).toContain("https://draft.test/7"))
            vi.advanceTimersByTime(IdleMillis)
            expect(agent.dialogs).toBe(0)
        })

        it("stays cancelled when the agent begins another task", async () => {
            const {socket} = await publish()
            const {isCancelled} = agent.share
            agent.cancel()
            socket.onmessage({data: JSON.stringify({kind: "tool", id: 2, name: "begin_task", arguments: {title: "Next"}})})
            expect(agent.dialogs).toBe(1)
            expect(isCancelled()).toBe(true)
            vi.advanceTimersByTime((await load()).IdleMillis)
            expect(agent.dialogs).toBe(0)
        })

        it("is cancelled when the agent is disconnected or the connection drops", async () => {
            const {connection} = await publish()
            connection.disconnect()
            expect(agent.share.isCancelled()).toBe(true)
            const {socket} = await publish()
            socket.onclose()
            expect(agent.share.isCancelled()).toBe(true)
        })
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
