import {Procedure} from "@opendaw/lib-std"
import {WasmProtocol} from "./WasmProtocol"
import {WasmRuntime} from "./WasmRuntime"

const own: Array<Procedure<WasmProtocol.ToWorker>> = []
new WasmRuntime({
    post: (message, transfer) => self.postMessage(message, {transfer}),
    listen: listener => own.push(listener)
})

const serve = ({port, module}: WasmProtocol.Connect): void => {
    const listeners: Array<Procedure<WasmProtocol.ToWorker>> = []
    new WasmRuntime({
        post: (message, transfer) => port.postMessage(message, {transfer}),
        listen: listener => listeners.push(listener)
    })
    port.onmessage = (event: MessageEvent<WasmProtocol.ToWorker>) => listeners.forEach(listener => listener(event.data))
    listeners.forEach(listener => listener({type: "init", module}))
}

self.addEventListener("message", (event: MessageEvent<WasmProtocol.ToWorker | WasmProtocol.Connect>) => {
    const message = event.data
    if (message.type === "connect") {
        serve(message)
        self.postMessage({type: "connected"} satisfies WasmProtocol.Connected)
    } else {
        own.forEach(listener => listener(message))
    }
})
self.addEventListener("messageerror", () => self.postMessage({type: "broken", reason: "a message could not be read"}))
