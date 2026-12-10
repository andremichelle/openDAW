import {describe, expect, it} from "vitest"
import {Messenger, Port} from "./messenger"

const createPort = (): Port => ({postMessage: () => {}, onmessage: null, onmessageerror: null})

describe("Messenger.for", () => {
    it("names the port in a messageerror", () => {
        const port = createPort()
        Messenger.for(port, "engine worklet (main side)")
        expect(() => port.onmessageerror?.(new MessageEvent("messageerror")))
            .toThrow("messageerror on engine worklet (main side)")
    })
    it("keeps the plain messageerror without a name", () => {
        const port = createPort()
        Messenger.for(port)
        expect(() => port.onmessageerror?.(new MessageEvent("messageerror"))).toThrow(/^messageerror$/)
    })
})
