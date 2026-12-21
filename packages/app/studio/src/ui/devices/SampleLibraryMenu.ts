import {isDefined, isNull, Nullable, UUID} from "@opendaw/lib-std"
import {PointerField} from "@opendaw/lib-box"
import {Pointers} from "@opendaw/studio-enums"
import {PluginEditorContext} from "@opendaw/studio-adapters"
import {OpenSampleAPI} from "@/opendaw-api/OpenSampleAPI"
import {SampleIndex, SampleIndexEntry, SampleIndexFolder} from "@/opendaw-api/SampleIndex"
import {SampleSelector, SampleSelectStrategy} from "@/ui/devices/SampleSelector"
import {StudioService} from "@/service/StudioService"

// A folder of the openDAW sample library as menu entries, choosing a sample loads it into a device's file pointer
export namespace SampleLibraryMenu {
    type Cache = { folder: Nullable<SampleIndexFolder>, failed: boolean }
    const caches: Map<string, Cache> = new Map()

    const resolve = (path: ReadonlyArray<string>): Cache => {
        const key = path.join("/")
        const existing = caches.get(key)
        if (isDefined(existing)) {return existing}
        const cache: Cache = {folder: null, failed: false}
        caches.set(key, cache)
        OpenSampleAPI.get().tree()
            .then(index => {
                const folder = path.reduce<Nullable<SampleIndexFolder>>((parent, name) => isNull(parent)
                    ? null
                    : parent.folders?.find(sub => sub.name === name) ?? null, {name: "", folders: index.folders})
                cache.folder = folder
                cache.failed = isNull(folder)
            }, error => {
                // the open menus say so, the next editor asks again
                console.warn(`The sample library '${key}' is not available`, error)
                cache.failed = true
                caches.delete(key)
            })
        return cache
    }

    export const entryOf = (service: StudioService, file: PointerField<Pointers.AudioFile>, path: ReadonlyArray<string>,
                            separatorBefore?: boolean): PluginEditorContext.MenuEntry => {
        const cache = resolve(path)
        return {
            label: path.at(-1) ?? "Library", separatorBefore,
            children: () => {
                const folder = cache.folder
                if (isNull(folder)) {return [{label: cache.failed ? "Not available" : "Loading...", selectable: false}]}
                return entriesOf(folder, service, file)
            }
        }
    }

    const entriesOf = (folder: SampleIndexFolder, service: StudioService,
                       file: PointerField<Pointers.AudioFile>): ReadonlyArray<PluginEditorContext.MenuEntry> => {
        const current = file.targetVertex.mapOr(vertex => UUID.toString(vertex.box.address.uuid), "")
        return [
            ...(folder.folders ?? []).map(sub => ({label: sub.name, children: () => entriesOf(sub, service, file)})),
            ...(folder.samples ?? []).map(entry => ({
                label: entry.name, checked: entry.uuid === current, action: () => load(service, file, entry)
            }))
        ]
    }

    const load = (service: StudioService, file: PointerField<Pointers.AudioFile>, entry: SampleIndexEntry): void =>
        new SampleSelector(service, SampleSelectStrategy.forDeviceFile(file))
            .newSample(SampleIndex.asSample(entry))
}
