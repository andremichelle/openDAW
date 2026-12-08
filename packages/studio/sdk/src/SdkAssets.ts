import {Option, panic} from "@opendaw/lib-std"
import {NamWasm, PluginPackages, Workers} from "@opendaw/studio-core"
import {WasmEngine} from "@opendaw/studio-core-wasm"

// the files the SDK serves under one folder, copied there by its build tool wrappers or `npx opendaw-sdk copy`
export namespace SdkAssets {
    export const DefaultBase = "/opendaw"

    export type Urls = {
        readonly workers: string
        readonly processor: string
        readonly offlineWorker: string
        readonly jobWorker: string
        readonly wasm: string
        readonly plugins: string
        readonly nam: string
    }

    export const urls = (base: string = DefaultBase): Urls => {
        const folder = base.replace(/\/$/, "")
        return {
            workers: `${folder}/workers-main.js`,
            processor: `${folder}/engine/wasm-processor.js`,
            offlineWorker: `${folder}/engine/wasm-offline-worker.js`,
            jobWorker: `${folder}/engine/wasm-job-worker.js`,
            wasm: `${folder}/engine`,
            plugins: `${folder}/plugins`,
            nam: `${folder}/nam.wasm`
        }
    }

    const installed: { current: Option<[string, Promise<void>]> } = {current: Option.None}

    // installs everything served under `base` once, a second call with the same folder waits for the first
    export const install = (base: string = DefaultBase): Promise<void> => installed.current.match({
        none: () => {
            const {workers, processor, offlineWorker, jobWorker, wasm, plugins, nam} = urls(base)
            const promise = Workers.install(workers).then(() => {
                NamWasm.install(nam)
                WasmEngine.install({processorUrl: processor, offlineWorkerUrl: offlineWorker, wasmUrl: wasm, jobWorkerUrl: jobWorker})
                return PluginPackages.serve(plugins)
            })
            installed.current = Option.wrap([urls(base).workers, promise])
            return promise
        },
        some: ([known, promise]) => known === urls(base).workers ? promise : panic(`The SDK's files are installed from ${known} already`)
    })
}
