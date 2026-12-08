import {readFileSync} from "node:fs"
import type {Connect, Plugin} from "vite"
import {SdkAssetFiles} from "./SdkAssetFiles.js"

export type OpenDAWViteOptions = { readonly base?: string }

// serves the SDK's runtime files under `base` in the dev server and emits them into the build
export const openDAW = ({base = "/opendaw"}: OpenDAWViteOptions = {}): Plugin => {
    const folder = base.replace(/^\/|\/$/g, "")
    const state: { root: string, files: Map<string, SdkAssetFiles.File> } = {root: process.cwd(), files: new Map()}
    const lookup = (path: string): SdkAssetFiles.File | undefined => {
        if (!state.files.has(path)) {
            state.files = new Map(SdkAssetFiles.list(state.root).map(file => [`/${folder}/${file.path}`, file]))
        }
        return state.files.get(path)
    }
    const middleware: Connect.NextHandleFunction = (request, response, next) => {
        Object.entries(SdkAssetFiles.IsolationHeaders).forEach(([name, value]) => response.setHeader(name, value))
        const path = decodeURIComponent((request.url ?? "").split("?")[0])
        if (!path.startsWith(`/${folder}/`)) {return next()}
        const file = lookup(path)
        if (file === undefined) {return next()}
        response.setHeader("Content-Type", SdkAssetFiles.contentType(file.path))
        response.end(readFileSync(file.source))
    }
    return {
        name: "opendaw-sdk",
        configResolved: config => {state.root = config.root},
        configureServer: server => {server.middlewares.use(middleware)},
        configurePreviewServer: server => {server.middlewares.use(middleware)},
        generateBundle() {
            SdkAssetFiles.list(state.root).forEach(({source, path}) =>
                this.emitFile({type: "asset", fileName: `${folder}/${path}`, source: readFileSync(source)}))
        }
    }
}
