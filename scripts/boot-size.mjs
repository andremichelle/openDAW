// prints what the studio loads at boot (files, main chunk by package, engine.wasm by crate), `--build` builds the studio first
import {execFileSync} from "node:child_process"
import {existsSync, readFileSync} from "node:fs"
import {brotliCompressSync} from "node:zlib"
import * as path from "node:path"

const dist = "packages/app/studio/dist"
const symbolsFile = "crates/target/wasm32-unknown-unknown/release/engine.symbols"
const engineFile = "wasm-engine/wasm/engine.wasm"
const runtimeFiles = [engineFile, "plugins/catalogue.json"]

if (process.argv.includes("--build")) {
    execFileSync("npx", ["turbo", "run", "build", "--filter=@opendaw/app-studio", "--output-logs=errors-only"], {stdio: "inherit"})
}
if (!existsSync(path.join(dist, "index.html"))) {throw new Error(`${dist} has no build, run with --build`)}

const kb = bytes => (bytes / 1024).toFixed(1)
const read = file => readFileSync(path.join(dist, file))
// the types public/.htaccess sends as brotli, everything else goes out as it is
const transferred = file => {
    if (!/\.(js|css|html|json|svg|xml|wasm)$/.test(file)) {return read(file).length}
    const compressed = path.join(dist, `${file}.br`)
    return existsSync(compressed) ? readFileSync(compressed).length : brotliCompressSync(read(file)).length
}
const table = (header, rows) => [`| ${header.join(" | ")} |`, `|${header.map(() => "---").join("|")}|`,
    ...rows.map(row => `| ${row.join(" | ")} |`)].join("\n")

const html = read("index.html").toString()
const entries = [...html.matchAll(/<script[^>]*src="\/([^"]+\.js)"|<link[^>]*rel="stylesheet"[^>]*href="\/([^"]+\.css)"/g)]
    .map(match => match[1] ?? match[2])
const scripts = new Set()
const follow = file => {
    if (scripts.has(file)) {return}
    scripts.add(file)
    const code = read(file).toString()
    for (const match of code.matchAll(/(?:^|[;}\s])(?:import|export)\s*(?:[\w${}\s,*]*?from\s*)?"\.\/([^"]+\.js)"/g)) {
        follow(match[1])
    }
}
entries.filter(file => file.endsWith(".js")).forEach(follow)
const styles = entries.filter(file => file.endsWith(".css"))
const fonts = [...new Set([...scripts, ...styles].flatMap(file => [...read(file).toString().matchAll(/\/(fonts\/[\w.-]+\.(?:woff2?|ttf|otf))/g)]
    .map(match => match[1])))].filter(font => existsSync(path.join(dist, font)))
const bootFiles = [...scripts, ...styles, ...fonts, ...runtimeFiles]
const bootRows = bootFiles.map(file => ({file, raw: read(file).length, sent: transferred(file)})).sort((a, b) => b.sent - a.sent)
console.log("## Files at boot\n")
console.log(table(["File", "Transferred KB", "Unpacked KB"], [
    ...bootRows.map(({file, raw, sent}) => [`\`${file.replace(/\.[0-9a-f-]{36}\./, ".")}\``, kb(sent), kb(raw)]),
    ["**sum**", `**${kb(bootRows.reduce((sum, row) => sum + row.sent, 0))}**`, `**${kb(bootRows.reduce((sum, row) => sum + row.raw, 0))}**`]
]))
console.log("")

const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/"
const decodeSegment = segment => {
    const values = []
    let value = 0
    let shift = 0
    for (const char of segment) {
        const digit = alphabet.indexOf(char)
        value += (digit & 31) << shift
        if (digit & 32) {
            shift += 5
        } else {
            values.push(value & 1 ? -(value >>> 1) : value >>> 1)
            value = 0
            shift = 0
        }
    }
    return values
}
const groupOf = source => {
    const clean = source.replace(/\?.*$/, "").replace(/^(\.\.\/)+/, "")
    const module = clean.match(/node_modules\/((?:@[^/]+\/)?[^/]+)/)
    if (module) {return module[1]}
    const app = clean.match(/^src\/([^/]+)(?:\/([^/]+)\/)?/)
    if (app) {return app[1] === "ui" && app[2] ? `app/studio ui/${app[2]}` : `app/studio ${app[1]}`}
    const workspace = clean.match(/^(lib|studio|app)\/([^/]+)\//)
    return workspace ? `${workspace[1]}/${workspace[2]}` : clean
}
const sourceBytes = file => {
    const map = JSON.parse(read(`${file}.map`).toString())
    const lines = read(file).toString().split("\n")
    const totals = new Map()
    let source = 0
    map.mappings.split(";").forEach((line, index) => {
        const length = lines[index]?.length ?? 0
        let column = 0
        const segments = line.length === 0 ? [] : line.split(",").map(segment => {
            const values = decodeSegment(segment)
            column += values[0]
            if (values.length > 1) {source += values[1]}
            return {column, source: values.length > 1 ? source : -1}
        })
        segments.forEach((segment, at) => {
            const end = at + 1 < segments.length ? segments[at + 1].column : length
            const group = segment.source < 0 ? "(no source)" : groupOf(map.sources[segment.source])
            totals.set(group, (totals.get(group) ?? 0) + end - segment.column)
        })
    })
    return totals
}
for (const file of [...scripts].filter(file => existsSync(path.join(dist, `${file}.map`)))) {
    const totals = [...sourceBytes(file)].sort((a, b) => b[1] - a[1])
    const sum = totals.reduce((total, [, bytes]) => total + bytes, 0)
    console.log(`## \`${file.replace(/\.[0-9a-f-]{36}\./, ".")}\` by package (minified KB, ${kb(sum)} in all)\n`)
    console.log(table(["Package", "KB", "%"], totals.filter(([, bytes]) => bytes >= 10240)
        .map(([group, bytes]) => [`\`${group}\``, kb(bytes), (bytes / sum * 100).toFixed(1)])))
    console.log("")
}

const leb = (bytes, at) => {
    let value = 0
    let shift = 0
    let offset = at
    while (true) {
        const byte = bytes[offset++]
        value += (byte & 127) * 2 ** shift
        if (!(byte & 128)) {return [value, offset]}
        shift += 7
    }
}
const functionSizes = wasm => {
    let at = 8
    let imported = 0
    const sizes = []
    while (at < wasm.length) {
        const id = wasm[at]
        const [size, start] = leb(wasm, at + 1)
        if (id === 2) {
            let [count, offset] = leb(wasm, start)
            for (let index = 0; index < count; index++) {
                const [moduleLength, afterModule] = leb(wasm, offset)
                const [nameLength, afterName] = leb(wasm, afterModule + moduleLength)
                offset = afterName + nameLength
                const kind = wasm[offset++]
                if (kind === 0) {imported++; offset = leb(wasm, offset)[1]}
                else if (kind === 1) {offset += 1; const [flags, next] = leb(wasm, offset); offset = leb(wasm, next)[1]; if (flags & 1) {offset = leb(wasm, offset)[1]}}
                else if (kind === 2) {const [flags, next] = leb(wasm, offset); offset = leb(wasm, next)[1]; if (flags & 1) {offset = leb(wasm, offset)[1]}}
                else if (kind === 3) {offset += 2}
                else {throw new Error(`import kind ${kind}`)}
            }
        }
        if (id === 10) {
            let [count, offset] = leb(wasm, start)
            for (let index = 0; index < count; index++) {
                const [bodySize, body] = leb(wasm, offset)
                sizes.push({index: imported + index, size: bodySize + body - offset})
                offset = body + bodySize
            }
        }
        at = start + size
    }
    return sizes
}
const legacyParts = name => {
    const parts = []
    let at = 3
    while (at < name.length && /\d/.test(name[at])) {
        const length = parseInt(name.slice(at), 10)
        at += String(length).length
        parts.push(name.slice(at, at + length))
        at += length
    }
    return parts
}
const crateOf = name => {
    if (name.startsWith("_ZN")) {
        const first = legacyParts(name)[0] ?? ""
        const inner = first.match(/^_?\$LT\$(?:\$RF\$|\$BP\$|mut\$u20\$)*([a-z_][a-z0-9_]*)\.\./)
        return inner ? inner[1] : first
    }
    if (name.startsWith("_R")) {
        const v0 = name.match(/C(?:s[0-9A-Za-z]*_)?(\d+)_?/)
        if (!v0) {return "(rust)"}
        const start = v0.index + v0[0].length
        return name.slice(start, start + Number(v0[1]))
    }
    return "(unmangled: exports, memcpy)"
}
const readable = name => name.startsWith("_ZN")
    ? legacyParts(name).filter(part => !/^h[0-9a-f]{16}$/.test(part)).join("::").replace(/\$LT\$/g, "<").replace(/\$GT\$/g, ">")
        .replace(/\$u20\$/g, " ").replace(/\$RF\$/g, "&").replace(/\$C\$/g, ",").replace(/\.\./g, "::")
    : name
if (existsSync(symbolsFile)) {
    const wasm = read(engineFile)
    const names = new Map(readFileSync(symbolsFile, "utf8").split("\n").filter(line => line.includes(":"))
        .map(line => [Number(line.slice(0, line.indexOf(":"))), line.slice(line.indexOf(":") + 1)]))
    const sizes = functionSizes(wasm)
    const missing = sizes.filter(({index}) => !names.has(index)).length
    if (missing > 0) {console.log(`> ${missing} functions of engine.wasm have no name in ${symbolsFile}, it belongs to another build\n`)}
    const code = sizes.reduce((sum, {size}) => sum + size, 0)
    const crates = new Map()
    sizes.forEach(({index, size}) => {
        const crate = crateOf(names.get(index) ?? "")
        crates.set(crate, (crates.get(crate) ?? 0) + size)
    })
    console.log(`## \`engine.wasm\` by crate (code KB, ${kb(code)} of ${kb(wasm.length)})\n`)
    console.log(table(["Crate", "KB", "%"], [...crates].sort((a, b) => b[1] - a[1]).filter(([, bytes]) => bytes >= 2048)
        .map(([crate, bytes]) => [`\`${crate}\``, kb(bytes), (bytes / code * 100).toFixed(1)])))
    console.log("\n## The 15 largest engine functions\n")
    console.log(table(["Function", "KB"], [...sizes].sort((a, b) => b.size - a.size).slice(0, 15)
        .map(({index, size}) => [`\`${readable(names.get(index) ?? `#${index}`).slice(0, 110)}\``, kb(size)])))
} else {
    console.log(`> no ${symbolsFile}, build the engine to see engine.wasm by crate`)
}
