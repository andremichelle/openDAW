import {EmptyExec, Exec, int, isDefined, Option, Procedure} from "@opendaw/lib-std"
import {Port} from "@opendaw/lib-runtime"
import {PluginSandboxMigrations} from "@opendaw/studio-adapters"

// code of a plugin from a file that is no editor runs in a hidden frame without the studio's origin, one per plugin
export namespace PluginSandbox {
    const TIMEOUT_MS = 5000
    const CSP = "default-src 'none'; script-src 'unsafe-inline' blob:; base-uri 'none'; form-action 'none'"

    // the frame's script: loads the module it is sent once, then answers every request with the module's results
    const script = (): string => `"use strict";
const run = ${PluginSandboxMigrations.runIn.toString()};
addEventListener("message", event => {
    const port = event.ports[0];
    if (port === undefined) {return;}
    const url = URL.createObjectURL(new Blob([event.data.code], {type: "text/javascript"}));
    const module = import(url).finally(() => URL.revokeObjectURL(url));
    port.onmessage = ({data: {id, snapshots}}) => module.then(loaded => {
        if (typeof loaded.default !== "function") {throw new Error("it exports no migration");}
        port.postMessage({id, answers: snapshots.map(snapshot => {
            try {return run(loaded.default, snapshot);} catch (error) {return String(error);}
        })});
    }).catch(error => port.postMessage({id, error: String(error)}));
}, {once: true});`

    // scripts evaluate code and import plugin modules from blobs, they reach nothing outside the frame
    const SCRIPTS_CSP = "default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' blob:; worker-src blob:; base-uri 'none'; form-action 'none'"

    // a copy without shared memory, a frame of another origin cannot take it, runs in the frame as its source text
    export const unshare = (value: unknown): unknown => {
        const copy = (item: unknown): unknown => {
            if (typeof SharedArrayBuffer !== "undefined") {
                if (item instanceof SharedArrayBuffer) {
                    const plain = new ArrayBuffer(item.byteLength)
                    new Uint8Array(plain).set(new Uint8Array(item))
                    return plain
                }
                if (ArrayBuffer.isView(item) && item.buffer instanceof SharedArrayBuffer) {
                    const plain = new ArrayBuffer(item.byteLength)
                    new Uint8Array(plain).set(new Uint8Array(item.buffer, item.byteOffset, item.byteLength))
                    return Reflect.construct(item.constructor, [plain])
                }
            }
            if (Array.isArray(item)) {return item.map(copy)}
            if (typeof item === "object" && item !== null
                && (Object.getPrototypeOf(item) === Object.prototype || Object.getPrototypeOf(item) === null)) {
                return Object.fromEntries(Object.entries(item).map(([key, entry]) => [key, copy(entry)]))
            }
            return item
        }
        return copy(value)
    }

    // the script worker's frame: starts the worker it is sent once and relays between it and the studio
    const scriptsScript = (): string => `"use strict";
const unshare = ${unshare.toString()};
addEventListener("message", event => {
    const port = event.ports[0];
    if (port === undefined) {return;}
    const worker = new Worker(URL.createObjectURL(new Blob([event.data.code], {type: "text/javascript"})));
    worker.onmessage = ({data}) => port.postMessage(unshare(data));
    port.onmessage = ({data}) => worker.postMessage(data);
}, {once: true});`

    const srcdoc = (source: string, csp: string): string => `<!doctype html><html><head><meta charset="utf-8">`
        + `<meta http-equiv="Content-Security-Policy" content="${csp}"></head>`
        + `<body><script>${source.replace(/<\/(script)/gi, "<\\/$1")}</script></body></html>`

    type Pending = { resolve: Procedure<ReadonlyArray<PluginSandboxMigrations.Result | string>>, reject: Procedure<unknown> }

    // a frame that runs code, `close` removes it and everything it started
    export type Opened<P> = { readonly port: P, readonly close: Exec }

    // the runner of a plugin's migrate.js and what closes its frame
    export type Migrations = { readonly runner: PluginSandboxMigrations.Runner, readonly release: Exec }

    const open = (code: string, page: string = srcdoc(script(), CSP)): Promise<Opened<MessagePort>> => new Promise((resolve, reject) => {
        if (typeof document === "undefined") {return reject(new Error("no sandbox in this environment"))}
        const frame = document.createElement("iframe")
        frame.setAttribute("sandbox", "allow-scripts")
        frame.setAttribute("allow", "cross-origin-isolated")
        frame.setAttribute("aria-hidden", "true")
        frame.hidden = true
        frame.addEventListener("load", () => {
            const channel = new MessageChannel()
            Option.wrap(frame.contentWindow).match({
                none: () => {
                    frame.remove()
                    reject(new Error("the sandbox did not open"))
                },
                some: window => {
                    window.postMessage({code}, "*", [channel.port2])
                    resolve({port: channel.port1, close: () => {
                        channel.port1.close()
                        frame.remove()
                    }})
                }
            })
        }, {once: true})
        frame.srcdoc = page
        document.body.appendChild(frame)
    })

    // the runner of a plugin's migrate.js, its frame opens with the first request
    export const migrations = (id: string, code: string): Migrations => {
        const state: { opened: Option<Promise<Opened<MessagePort>>>, next: int, released: boolean } =
            {opened: Option.None, next: 0, released: false}
        const pending: Map<int, Pending> = new Map()
        const portOf = (): Promise<MessagePort> => state.opened.unwrapOrElse(() => {
            const opening = open(code).then(opened => {
                opened.port.onmessage = ({data}: MessageEvent) => {
                    const answered = Reflect.get(Object(data), "id")
                    const request = typeof answered === "number" ? pending.get(answered) : undefined
                    if (!isDefined(request) || typeof answered !== "number") {return}
                    pending.delete(answered)
                    const answers: unknown = Reflect.get(Object(data), "answers")
                    if (!Array.isArray(answers)) {return request.reject(new Error(String(Reflect.get(Object(data), "error"))))}
                    request.resolve(answers.map((answer: unknown) => PluginSandboxMigrations.isResult(answer) ? answer
                        : typeof answer === "string" ? answer : "an answer of the wrong shape"))
                }
                return opened
            })
            opening.catch(() => {state.opened = Option.None})
            state.opened = Option.wrap(opening)
            return opening
        }).then(({port}) => port)
        const removed = (): Error => new Error(`${id} was removed`)
        const release = (): void => {
            state.released = true
            state.opened.ifSome(opening => opening.then(({close}) => close(), EmptyExec))
            state.opened = Option.None
            pending.forEach(({reject}) => reject(removed()))
            pending.clear()
        }
        const ask = (port: MessagePort, snapshots: ReadonlyArray<PluginSandboxMigrations.Snapshot>)
            : Promise<ReadonlyArray<PluginSandboxMigrations.Result | string>> => new Promise((resolve, reject) => {
            if (state.released) {return reject(removed())}
            const requestId = state.next++
            const timeout = setTimeout(() => {
                pending.delete(requestId)
                reject(new Error(`the migration of ${id} did not answer in ${TIMEOUT_MS} ms`))
            }, TIMEOUT_MS)
            pending.set(requestId, {
                resolve: answers => {
                    clearTimeout(timeout)
                    if (answers.length !== snapshots.length) {return reject(new Error(`the migration of ${id} answered ${answers.length} of ${snapshots.length}`))}
                    resolve(answers)
                },
                reject: reason => {
                    clearTimeout(timeout)
                    reject(reason)
                }
            })
            port.postMessage({id: requestId, snapshots})
        })
        const runner: PluginSandboxMigrations.Runner = snapshots =>
            state.released ? Promise.reject(removed()) : portOf().then(port => ask(port, snapshots))
        return {runner, release}
    }

    // the script worker `code` (one classic script) in a frame of its own, what it sends arrives without shared memory
    export const scriptWorker = async (code: string): Promise<Opened<Port>> => {
        const {port, close} = await open(code, srcdoc(scriptsScript(), SCRIPTS_CSP))
        return {
            port: {
                postMessage: (message: unknown, transfer?: Array<Transferable>) => port.postMessage(unshare(message), transfer ?? []),
                get onmessage() {return port.onmessage},
                set onmessage(listener) {port.onmessage = listener},
                get onmessageerror() {return port.onmessageerror},
                set onmessageerror(listener) {port.onmessageerror = listener}
            },
            close
        }
    }
}
