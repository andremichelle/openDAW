import {cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync} from "node:fs"
import {execFileSync} from "node:child_process"
import {tmpdir} from "node:os"
import * as path from "node:path"
import {Colors} from "../../enums/src/Colors"
import {block, REPOSITORY, renderFormats, source} from "./formats"

const SITE = path.resolve(REPOSITORY, "packages/studio/docs/plugins")
const GUIDE = path.resolve(REPOSITORY, "packages/studio/plugin-docs/docs/guide")
const CRATES = ["abi", "dsp", "math"]
const SKILL = path.resolve(REPOSITORY, "packages/studio/plugin-docs/skill/SKILL.md")
const API_FILES = [
    "packages/studio/adapters/src/plugins/PluginEditorContext.ts",
    "packages/studio/plugin-ui/src/DefaultFactory.tsx",
    "packages/studio/adapters/src/plugins/PluginImportModule.ts",
    "packages/studio/adapters/src/plugins/PluginScriptContext.ts",
    "packages/studio/adapters/src/plugins/PluginSandboxMigrations.ts",
    "packages/studio/adapters/src/plugins/PluginManifest.ts"
]

// the rustdoc of the crates a plugin's DSP uses, served under /docs/plugins/rust/
const buildRustdoc = (): void => {
    const target = mkdtempSync(path.join(tmpdir(), "plugin-rustdoc-"))
    execFileSync("cargo", ["doc", "--no-deps", "--target-dir", target, ...CRATES.flatMap(crate => ["-p", crate])],
        {cwd: path.resolve(REPOSITORY, "crates"), stdio: "inherit"})
    const output = path.join(SITE, "rust")
    rmSync(output, {recursive: true, force: true})
    cpSync(path.join(target, "doc"), output, {recursive: true})
    rmSync(target, {recursive: true, force: true})
    writeFileSync(path.join(output, "index.html"), '<!doctype html><meta http-equiv="refresh" content="0; url=abi/index.html">')
}

const braces = (line: string): number => (line.match(/\{/g) ?? []).length - (line.match(/\}/g) ?? []).length

// the public items of a crate's lib.rs with their documentation, function bodies left out
const publicItems = (relative: string): string => {
    const lines = source(relative).split("\n")
    const state = {index: 0, depth: 0, docs: new Array<string>(), output: new Array<string>()}
    while (state.index < lines.length) {
        const line = lines[state.index++]
        const trimmed = line.trim()
        if (state.depth === 0 && trimmed.startsWith("///")) {
            state.docs.push(line)
            continue
        }
        if (state.depth === 0 && trimmed.startsWith("#[")) {continue}
        if (state.depth === 0 && /^pub (fn|unsafe fn|struct|enum|trait|const|type|static)\b|^macro_rules!/.test(trimmed)) {
            const isFunction = /^pub (unsafe )?fn/.test(trimmed)
            const item = {lines: [line], depth: braces(line), opened: line.includes("{")}
            while (!item.opened && !/;\s*$/.test(item.lines[item.lines.length - 1]) && state.index < lines.length) {
                const next = lines[state.index++]
                item.lines.push(next)
                item.depth += braces(next)
                item.opened = next.includes("{")
            }
            while (item.depth > 0 && state.index < lines.length) {
                const next = lines[state.index++]
                item.depth += braces(next)
                if (!isFunction) {item.lines.push(next)}
            }
            const text = item.lines.join("\n")
            state.output.push(...state.docs, isFunction ? `${text.slice(0, text.indexOf("{")).trimEnd()} { ... }` : text, "")
        } else {
            state.depth += braces(line)
        }
        state.docs.length = 0
    }
    return state.output.join("\n").trim()
}

// the public items of every module of a crate, with the module's first line of documentation
const modules = (crate: string): string => source(`crates/${crate}/src/lib.rs`).split("\n")
    .flatMap(line => {
        const name = /^pub mod (\w+);/.exec(line.trim())?.[1]
        if (name === undefined) {return []}
        const file = [`crates/${crate}/src/${name}.rs`, `crates/${crate}/src/${name}/mod.rs`]
            .find(candidate => existsSync(path.resolve(REPOSITORY, candidate)))
        if (file === undefined) {return []}
        const items = publicItems(file)
        return items === "" ? [] : [`### ${crate}::${name}`, "", block("rust", items), ""]
    }).join("\n")

const withoutFrontMatter = (text: string): string => text.replace(/^---\n[\s\S]*?\n---\n+/, "")

// one markdown file with everything an AI agent needs to build a plugin
const renderLlms = (): string => [
    withoutFrontMatter(readFileSync(path.resolve(REPOSITORY, "packages/studio/plugin-docs/docs/index.md"), "utf8")),
    ...readdirSync(GUIDE).filter(name => name.endsWith(".md") && !name.startsWith("17-")).sort()
        .map(name => withoutFrontMatter(readFileSync(path.join(GUIDE, name), "utf8"))),
    withoutFrontMatter(renderFormats()),
    "# The TypeScript API",
    "",
    "The declarations a plugin's editor, import module, script module and migration get, with their documentation.",
    "",
    ...API_FILES.flatMap(file => [`## ${path.basename(file)}`, "", block(file.endsWith("x") ? "tsx" : "typescript", source(file)), ""]),
    "# The Rust API",
    "",
    "The public items of the crates a plugin's DSP depends on, bodies left out. Methods of types are in the rustdoc,",
    "rustdoc at https://dev.opendaw.studio/docs/plugins/rust/abi/index.html.",
    "",
    "## crate abi", "", block("rust", publicItems("crates/abi/src/lib.rs")), "",
    ...["dsp", "math"].flatMap(crate => [`## crate ${crate}`, "", block("rust", publicItems(`crates/${crate}/src/lib.rs`)), "",
        modules(crate), ""])
].join("\n\n")
    .replace(/\]\(\.\/(\d\d-[\w-]+)\.md(#[\w-]+)?\)/g, "](https://dev.opendaw.studio/docs/plugins/guide/$1/$2)")
    .replace(/\]\(\.\/guide\/(\d\d-[\w-]+)\.md(#[\w-]+)?\)/g, "](https://dev.opendaw.studio/docs/plugins/guide/$1/$2)")
    .replace(/\]\(\//g, "](https://dev.opendaw.studio/docs/plugins/")

// TypeScript spells ColorName out as the union of all colour names, the pages name it again
const nameColors = (): void => {
    const gap = "(?:\\s|<[^>]+>)*\\|(?:\\s|<[^>]+>)*"
    const union = new RegExp(Object.keys(Colors).map(name => `'${name}'`).join(gap), "g")
    const link = `<a href="/docs/plugins/module/plugineditorcontext/colorname" class="no-underline hover:underline">ColorName</a>`
    const walk = (folder: string): ReadonlyArray<string> => readdirSync(folder, {withFileTypes: true})
        .flatMap(entry => entry.isDirectory()
            ? (entry.name === "rust" ? [] : walk(path.join(folder, entry.name)))
            : /\.(html|md)$/.test(entry.name) ? [path.join(folder, entry.name)] : [])
    walk(SITE).forEach(file => {
        const text = readFileSync(file, "utf8")
        const named = text.replace(union, file.endsWith(".md") ? "ColorName" : link)
        if (named !== text) {writeFileSync(file, named)}
    })
}

const fail = (message: string): never => {throw new Error(message)}

// the agent skill at .well-known/agent-skills/, where `npx skills add https://dev.opendaw.studio/docs/plugins` looks
const writeSkill = (llms: string): void => {
    const folder = path.join(SITE, ".well-known", "agent-skills")
    const cookbook = readdirSync(GUIDE).find(name => name.startsWith("17-")) ?? fail("no cookbook page")
    const files: ReadonlyArray<[string, string]> = [
        ["SKILL.md", readFileSync(SKILL, "utf8")],
        ["references/plugins.md", llms],
        ["references/cookbook.md", withoutFrontMatter(readFileSync(path.join(GUIDE, cookbook), "utf8"))]
    ]
    rmSync(folder, {recursive: true, force: true})
    files.forEach(([name, text]) => {
        mkdirSync(path.dirname(path.join(folder, "opendaw-plugin", name)), {recursive: true})
        writeFileSync(path.join(folder, "opendaw-plugin", name), text)
    })
    const description = /^description: (.*)$/m.exec(files[0][1])?.[1] ?? fail("SKILL.md has no description")
    writeFileSync(path.join(folder, "index.json"), JSON.stringify({
        skills: [{name: "opendaw-plugin", description, files: files.map(([name]) => name)}]
    }, null, 2))
}

nameColors()
buildRustdoc()
const llms = renderLlms()
writeFileSync(path.join(SITE, "llms.txt"), llms)
writeSkill(llms)
console.log(`plugin docs: ${SITE}`)
