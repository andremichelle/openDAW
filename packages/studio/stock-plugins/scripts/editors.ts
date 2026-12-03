import {existsSync, mkdirSync, readdirSync, readFileSync} from "node:fs"
import * as path from "node:path"
import {fileURLToPath} from "node:url"
import {build, Plugin} from "esbuild"
import {compile} from "sass"
import {SharedModules} from "../src/SharedModules"

const root = path.dirname(fileURLToPath(import.meta.url))
const STOCK_DEVICES = path.resolve(root, "../../../../crates/stock-devices")
const DIST = path.resolve(root, "../dist/plugins")

type Manifest = { readonly id: string, readonly key: string, readonly editor?: string }

// `import css from "./X.sass?inline"`: the compiled css as the module's default export
const sassInline: Plugin = {
    name: "sass-inline",
    setup(builder) {
        builder.onResolve({filter: /\.sass\?inline$/}, ({path: file, resolveDir}) =>
            ({path: path.resolve(resolveDir, file.replace(/\?inline$/, "")), namespace: "sass-inline"}))
        builder.onLoad({filter: /.*/, namespace: "sass-inline"}, ({path: file}) =>
            ({contents: `export default ${JSON.stringify(compile(file, {style: "compressed"}).css)}`, loader: "js"}))
    }
}

// every stock plugin with an editor: editor/<Key>Editor.tsx becomes <outDir>/<id>/<editor>, returns the files written
export const buildEditors = async (outDir: string = DIST): Promise<ReadonlyArray<string>> => {
    const plugins: ReadonlyArray<{ folder: string, manifest: Manifest }> = readdirSync(STOCK_DEVICES)
        .map(crate => path.join(STOCK_DEVICES, crate))
        .filter(folder => existsSync(path.join(folder, "plugin.json")))
        .map(folder => ({folder, manifest: JSON.parse(readFileSync(path.join(folder, "plugin.json"), "utf8"))}))
        .filter(({manifest}) => typeof manifest.editor === "string")
    const written: Array<string> = []
    for (const {folder, manifest} of plugins) {
        const entry = path.join(folder, "editor", `${manifest.key}Editor.tsx`)
        if (!existsSync(entry)) {throw new Error(`${manifest.id}: no editor source ${entry}`)}
        const outfile = path.join(outDir, manifest.id, manifest.editor ?? "editor.js")
        mkdirSync(path.dirname(outfile), {recursive: true})
        await build({
            entryPoints: [entry], outfile, bundle: true, format: "esm", platform: "browser", target: "es2022", minify: true,
            jsx: "transform", jsxFactory: "createElement", jsxFragment: "Fragment",
            external: [...SharedModules], plugins: [sassInline], logLevel: "warning"
        })
        written.push(outfile)
    }
    return written
}
