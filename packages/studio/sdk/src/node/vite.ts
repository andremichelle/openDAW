import {readFileSync} from "node:fs"
import type {Connect, Plugin} from "vite"
import {SdkAssetFiles} from "./SdkAssetFiles.js"

export type OpenDAWViteOptions = { readonly base?: string }

// serves the SDK's runtime files under `base` in the dev server and emits them into the build
export const openDAW = ({base = "/opendaw"}: OpenDAWViteOptions = {}): Plugin => {
    const folder = base.replace(/^\/|\/$/g, "")
    const state: { files: Map<string, SdkAssetFiles.File> } = {files: new Map()}
    const lookup = (path: string): SdkAssetFiles.File | undefined => {
        if (!state.files.has(path)) {
            state.files = new Map(SdkAssetFiles.list().map(file => [`/${folder}/${file.path}`, file]))
        }
        return state.files.get(path)
    }
    const middleware: Connect.NextHandleFunction = (request, response, next) => {
        Object.entries(SdkAssetFiles.IsolationHeaders).forEach(([name, value]) => response.setHeader(name, value))
        const raw = (request.url ?? "").split("?")[0]
        if (!raw.startsWith(`/${folder}/`)) {return next()}
        const file = lookup(raw)
        if (file === undefined) {return next()}
        response.setHeader("Content-Type", SdkAssetFiles.contentType(file.path))
        response.end(readFileSync(file.source))
    }
    return {
        name: "opendaw-sdk",
        configureServer: server => {server.middlewares.use(middleware)},
        configurePreviewServer: server => {server.middlewares.use(middleware)},
        generateBundle() {
            SdkAssetFiles.list().forEach(({source, path}) =>
                this.emitFile({type: "asset", fileName: `${folder}/${path}`, source: readFileSync(source)}))
        }
    }
}
