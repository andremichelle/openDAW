import {readFileSync} from "node:fs"
import {SdkAssetFiles} from "./SdkAssetFiles.js"

export type OpenDAWWebpackOptions = { readonly base?: string }

// the members of webpack 5's compiler this plugin uses, so the SDK needs no webpack dependency
type Tap<T> = { tap(options: string | { name: string, stage: number }, callback: (value: T) => void): void }
type Compilation = {
    hooks: { processAssets: Tap<unknown> }
    emitAsset(file: string, source: unknown): void
}
type Header = { key: string, value: string }
type Headers = Record<string, string> | Array<Header> | ((...args: Array<unknown>) => Record<string, string> | Array<Header>)
type Compiler = {
    context: string
    options: { devServer?: { headers?: Headers }, module: { rules: Array<unknown> } }
    hooks: { thisCompilation: Tap<Compilation> }
    webpack: {
        Compilation: { PROCESS_ASSETS_STAGE_ADDITIONAL: number }
        sources: { RawSource: new (buffer: Buffer) => unknown }
    }
}

// emits the SDK's runtime files under `base`, in the dev server and in the build
export class OpenDAWWebpackPlugin {
    // the openDAW packages import their modules without a file extension, which webpack refuses in an ES module
    static readonly ExtensionlessRule = {test: /\.m?js$/, include: /[\\/]@opendaw[\\/]/, resolve: {fullySpecified: false}}

    readonly #folder: string

    constructor({base = "/opendaw"}: OpenDAWWebpackOptions = {}) {
        this.#folder = base.replace(/^\/|\/$/g, "")
    }

    apply(compiler: Compiler): void {
        const name = "opendaw-sdk"
        const devServer = compiler.options.devServer ??= {}
        const headers = devServer.headers
        const isolation = Object.entries(SdkAssetFiles.IsolationHeaders).map(([key, value]) => ({key, value}))
        const merge = (own: Exclude<Headers, Function> | undefined): Array<Header> =>
            [...isolation, ...(Array.isArray(own) ? own : Object.entries(own ?? {}).map(([key, value]) => ({key, value})))]
        devServer.headers = typeof headers === "function" ? (...args: Array<unknown>) => merge(headers(...args)) : merge(headers)
        compiler.options.module.rules.push(OpenDAWWebpackPlugin.ExtensionlessRule)
        const {Compilation, sources: {RawSource}} = compiler.webpack
        compiler.hooks.thisCompilation.tap(name, compilation =>
            compilation.hooks.processAssets.tap({name, stage: Compilation.PROCESS_ASSETS_STAGE_ADDITIONAL}, () =>
                SdkAssetFiles.list(compiler.context).forEach(({source, path}) =>
                    compilation.emitAsset(`${this.#folder}/${path}`, new RawSource(readFileSync(source))))))
    }
}
