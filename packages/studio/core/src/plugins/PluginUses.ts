import {Arrays, Provider, tryCatch} from "@opendaw/lib-std"
import {Promises} from "@opendaw/lib-runtime"
import {GraphBytes} from "@opendaw/lib-box"
import {PluginBindings, PluginBoxNames, ProjectSkeleton} from "@opendaw/studio-adapters"
import {Workers} from "../Workers"
import {ProjectPaths} from "../project/ProjectPaths"
import {TemplatePaths} from "../project/TemplatePaths"
import {ProjectCopies} from "../project/ProjectCopies"

// which plugin versions the open project and the projects, templates, copies and presets on this device name, read from their files without decoding them
export namespace PluginUses {
    const PresetFolder = "presets/user"
    const PresetExtension = ".odp"
    const PresetHeaderSize = 8

    const open: { names: Provider<Iterable<string>> } = {names: () => Arrays.empty()}

    // the box names of the open project, saved or not
    export const installOpenNames = (names: Provider<Iterable<string>>): void => {open.names = names}

    const exact = (bytes: Uint8Array): ArrayBuffer => bytes.slice().buffer

    const projectNames = (bytes: Uint8Array): ReadonlyArray<string> => ProjectSkeleton.boxNames(exact(bytes))

    const presetNames = (bytes: Uint8Array): ReadonlyArray<string> =>
        Array.from(GraphBytes.names(exact(bytes.subarray(PresetHeaderSize))), name => PluginBindings.versioned(name))

    const entriesOf = async (folder: string, kind: "file" | "directory"): Promise<ReadonlyArray<string>> =>
        await Workers.Opfs.exists(folder) ? (await Workers.Opfs.list(folder)).filter(entry => entry.kind === kind).map(({name}) => name) : []

    const projectFiles = async (): Promise<ReadonlyArray<string>> => (await Promise.all(
        [ProjectPaths.Folder, ProjectCopies.Folder, TemplatePaths.Folder].map(async folder =>
            (await entriesOf(folder, "directory")).map(name => `${folder}/${name}/${ProjectPaths.ProjectFile}`)))).flat()

    const presetFiles = async (): Promise<ReadonlyArray<string>> =>
        (await entriesOf(PresetFolder, "file")).filter(name => name.endsWith(PresetExtension)).map(name => `${PresetFolder}/${name}`)

    // the ones of `builds` in use, all of them when a file cannot be read: nobody knows what it needs
    export const among = async (builds: ReadonlyArray<string>): Promise<ReadonlyArray<string>> => {
        const used = new Set<string>()
        const files = [...(await projectFiles()).map(path => ({path, namesOf: projectNames})), ...(await presetFiles()).map(path => ({path, namesOf: presetNames}))]
        for (const {path, namesOf} of files) {
            if (!await Workers.Opfs.exists(path)) {continue}
            const bytes = await Promises.tryCatch(Workers.Opfs.read(path))
            if (bytes.status === "rejected") {return builds}
            const names = tryCatch(() => namesOf(bytes.value))
            if (names.status === "failure") {return builds}
            names.value.forEach(name => PluginBoxNames.buildOf(name).ifSome(build => used.add(build)))
        }
        // asked last, a device may have entered the project while the files were read
        Array.from(open.names()).forEach(name => PluginBoxNames.buildOf(PluginBindings.versioned(name)).ifSome(build => used.add(build)))
        return builds.filter(build => used.has(build))
    }
}
