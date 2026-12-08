import {existsSync, mkdirSync} from "node:fs"
import * as path from "node:path"
import {build, Plugin} from "esbuild"
import {compile} from "sass"
import {Func, panic} from "../../../lib/std/src/lang"
import {SharedModules} from "../../plugin-ui/src/SharedModules"
import {Catalogue} from "./catalogue"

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
export const buildEditors = (outDir: string = Catalogue.PLUGINS): Promise<ReadonlyArray<string>> =>
    buildBrowserModules(outDir, "editor", key => path.join("editor", `${key}Editor.tsx`))

// every stock plugin with an import module: import/<Key>Import.ts becomes <outDir>/<id>/<import>, built as an editor
export const buildImports = (outDir: string = Catalogue.PLUGINS): Promise<ReadonlyArray<string>> =>
    buildBrowserModules(outDir, "import", key => path.join("import", `${key}Import.ts`))

const buildBrowserModules = async (outDir: string, kind: "editor" | "import",
                                   sourceOf: Func<string, string>): Promise<ReadonlyArray<string>> => {
    const plugins = Catalogue.entries().filter(({manifest}) => typeof manifest[kind] === "string")
    const written: Array<string> = []
    for (const plugin of plugins) {
        const id = Catalogue.textOf(plugin, "id")
        const entry = path.join(plugin.folder, sourceOf(Catalogue.textOf(plugin, "key")))
        if (!existsSync(entry)) {return panic(`${id}: no ${kind} source ${entry}`)}
        const outfile = path.join(outDir, id, Catalogue.textOf(plugin, kind))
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
