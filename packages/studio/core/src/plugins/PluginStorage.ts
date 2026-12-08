import {Promises} from "@opendaw/lib-runtime"
import {Workers} from "../Workers"
import {PluginPackage} from "./PluginPackage"
import {PluginPackages} from "./PluginPackages"

// plugins installed from an .odplug live in OPFS `plugins/<id>.odplug` and are installed again at the next start
export namespace PluginStorage {
    export const Folder = "plugins"
    export const Extension = ".odplug"

    export type Failure = { readonly file: string, readonly reason: unknown }

    const pathOf = (id: string): string => `${Folder}/${id}${Extension}`

    export const list = async (): Promise<ReadonlyArray<string>> => {
        if (!await Workers.Opfs.exists(Folder)) {return []}
        const entries = await Workers.Opfs.list(Folder)
        return entries.filter(({kind, name}) => kind === "file" && name.endsWith(Extension)).map(({name}) => name)
    }

    // installs the archive and keeps it, a plugin that does not install is not kept
    export const install = async (archive: ArrayBuffer): Promise<PluginPackage> => {
        const plugin = await PluginPackages.install(archive)
        const written = await Promises.tryCatch(Workers.Opfs.write(pathOf(plugin.manifest.id), new Uint8Array(archive)))
        if (written.status === "rejected") {
            throw new Error(`${plugin.manifest.name} is installed for this session but could not be kept (${String(written.error)})`)
        }
        return plugin
    }

    // the plugin stays in this session, the next start does not install it
    export const remove = (id: string): Promise<void> => Workers.Opfs.delete(pathOf(id))

    // every kept plugin, the ones that fail are returned and stay kept
    export const restore = async (): Promise<ReadonlyArray<Failure>> => {
        const failures: Array<Failure> = []
        for (const file of await list()) {
            const restored = await Promises.tryCatch(Workers.Opfs.read(`${Folder}/${file}`)
                .then(bytes => PluginPackages.install(bytes.slice().buffer)))
            if (restored.status === "rejected") {
                failures.push({file, reason: restored.error})
            } else if (`${restored.value.manifest.id}${Extension}` !== file) {
                failures.push({file, reason: new Error(`it holds the plugin ${restored.value.manifest.id}`)})
            }
        }
        return failures
    }
}
