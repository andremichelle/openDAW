import * as path from "node:path"
import {fileURLToPath} from "node:url"
import {build, Plugin} from "esbuild"
import {compile} from "sass"

const root = path.dirname(fileURLToPath(import.meta.url))
const REPOSITORY = path.resolve(root, "../../../..")

// `import css from "./X.sass?inline"`: the compiled css as the module's default export
const sassInline: Plugin = {
    name: "sass-inline",
    setup(builder) {
        builder.onResolve({filter: /\.sass\?inline$/}, ({path: file, resolveDir}) =>
            ({path: path.resolve(resolveDir, file.replace(/\?inline$/, "")), namespace: "sass-inline"}))
        builder.onLoad({filter: /.*/, namespace: "sass-inline"}, ({path: file}) => ({
            contents: `export default ${JSON.stringify(compile(file, {
                style: "compressed", loadPaths: [path.join(REPOSITORY, "node_modules")]
            }).css)}`, loader: "js"
        }))
    }
}

// the frame takes three namespaces of studio-adapters from their sources, its index would bring the whole studio model
const ADAPTERS = path.join(REPOSITORY, "packages/studio/adapters/src")
const adaptersSubset: Plugin = {
    name: "adapters-subset",
    setup(builder) {
        builder.onResolve({filter: /^@opendaw\/studio-adapters$/}, () => ({path: "studio-adapters", namespace: "adapters-subset"}))
        builder.onLoad({filter: /.*/, namespace: "adapters-subset"}, () => ({
            contents: [
                `export {GrooveMappings} from "./grooves/GrooveMappings"`,
                `export {SchemaParameters} from "./devices/plugins/SchemaParameters"`,
                `export {PluginBoxes} from "./plugins/PluginBoxes"`,
                `export {PluginModules} from "./plugins/PluginModules"`
            ].join("\n"), loader: "ts", resolveDir: ADAPTERS
        }))
    }
}

// the runtime as one classic script, inlined into every frame's srcdoc
await build({
    entryPoints: [path.resolve(root, "../src/FrameRuntime.ts")], outfile: path.resolve(root, "../dist/frame-runtime.js"),
    bundle: true, format: "iife", platform: "browser", target: "es2022", minify: true,
    jsx: "transform", jsxFactory: "createElement", jsxFragment: "Fragment", plugins: [adaptersSubset, sassInline], logLevel: "warning"
})
