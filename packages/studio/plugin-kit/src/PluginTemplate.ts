import {cpSync, existsSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync} from "node:fs"
import * as path from "node:path"
import {fileURLToPath} from "node:url"

// a new plugin folder from the template: an audio effect with one parameter, its DSP and its editor
export namespace PluginTemplate {
    const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
    const template = path.join(root, "template")
    const kitVersion = (): string => JSON.parse(readFileSync(path.join(root, "package.json"), "utf8")).version

    const files = (folder: string): ReadonlyArray<string> => readdirSync(folder).flatMap(name => {
        const file = path.join(folder, name)
        return statSync(file).isDirectory() ? files(file) : [file]
    })

    export const create = (target: string, id: string, name: string): void => {
        if (!/^[a-z][a-z0-9._-]{0,127}$/.test(id)) {throw new Error(`'${id}' is no plugin id (a letter, then lower case, digits, '.', '_', '-')`)}
        if (!/^[A-Za-z][A-Za-z0-9 ]{0,31}$/.test(name)) {throw new Error(`'${name}' is no plugin name (letters, digits, spaces)`)}
        if (existsSync(target) && readdirSync(target).length > 0) {throw new Error(`${target} is not empty`)}
        cpSync(template, target, {recursive: true})
        // npm drops a .gitignore from a package, the template carries it without the dot
        renameSync(path.join(target, "gitignore"), path.join(target, ".gitignore"))
        // a package.json in the template would be a workspace of the openDAW repository
        renameSync(path.join(target, "package.template.json"), path.join(target, "package.json"))
        const key = name.replace(/ /g, "")
        const replacements: ReadonlyArray<[string, string]> = [
            ["__ID__", id], ["__NAME__", name], ["__KEY__", key], ["__KIT_VERSION__", kitVersion()],
            ["__CRATE__", id.replace(/[^a-z0-9]+/g, "-")], ["__MODULE__", id.replace(/[^a-z0-9]+/g, "_")]
        ]
        files(target).forEach(file => {
            const content = readFileSync(file, "utf8")
            const replaced = replacements.reduce((text, [token, value]) => text.replaceAll(token, value), content)
            if (replaced !== content) {writeFileSync(file, replaced)}
        })
    }
}
