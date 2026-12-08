import {copyFileSync, mkdirSync, readFileSync, rmSync} from "node:fs"
import * as path from "node:path"
import {fileURLToPath} from "node:url"
import {build, Plugin} from "esbuild"
import {compile} from "sass"

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const dist = path.join(root, "dist")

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

// the published dependencies stay imports, the private studio-icons and studio-scrollbars are bundled in
const {dependencies} = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8"))
const external = Object.keys(dependencies).flatMap(name => [name, `${name}/*`])

rmSync(path.join(dist, "index.js"), {force: true})
await build({
    entryPoints: [path.join(root, "src/index.ts")], outfile: path.join(dist, "index.js"),
    bundle: true, format: "esm", platform: "browser", target: "es2022", external, sourcemap: true,
    jsx: "transform", jsxFactory: "createElement", jsxFragment: "Fragment", plugins: [sassInline], logLevel: "warning"
})
mkdirSync(path.join(dist, "sass"), {recursive: true})
for (const name of ["colors", "mixins", "value-labels"]) {
    copyFileSync(path.join(root, "src", `${name}.sass`), path.join(dist, "sass", `${name}.sass`))
}
