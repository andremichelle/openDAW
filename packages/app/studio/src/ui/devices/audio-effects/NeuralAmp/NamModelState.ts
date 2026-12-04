import {
    asInstanceOf, DefaultObservableValue, Editing, Errors, Exec, isDefined, Lifecycle, MutableObservableOption, Nullable,
    Optional, Procedure, SortedSet, tryCatch
} from "@opendaw/lib-std"
import {BoxGraph, PointerField} from "@opendaw/lib-box"
import {NeuralAmpModelBox} from "@opendaw/studio-boxes"
import {PluginEditorContext} from "@opendaw/studio-adapters"
import {NamModel} from "@opendaw/nam-wasm"
import {NamModelControls as NamModelView} from "@opendaw/plugin-ui"
import {showNamModelDialog} from "./NamModelDialog"
import {NamLocal} from "./NamLocal"
import {NamTone3000, PackMeta, readPackMetaFromId, scanCachedModels} from "./NamTone3000"

const SizeOrder: ReadonlyArray<string> = ["standard", "lite", "feather", "nano", "custom"]

type PackModel = PackMeta["models"][number]

// The model of a Neural Amp Modeler pointer: its pack, the download of another model of the pack, the menu and the
// labels, shown by the studio's panel or a frame's
export namespace NamModelState {
    export type Labels = Omit<NamModelView.View, "element" | "logo">

    export type State = {
        readonly menu: () => ReadonlyArray<PluginEditorContext.MenuEntry>
        readonly step: Procedure<-1 | 1>
        readonly info: Exec
        readonly tone3000: Exec
        readonly local: Exec
        // shows the labels from now on
        readonly bind: Procedure<Labels>
    }

    export const create = (lifecycle: Lifecycle, boxGraph: BoxGraph, editing: Editing, pointer: PointerField): State => {
        const model = lifecycle.own(new DefaultObservableValue<Nullable<NamModel>>(null))
        const packMeta = lifecycle.own(new MutableObservableOption<PackMeta>())
        const cachedModelIds = new SortedSet<number, number>(id => id, (a, b) => a - b)
        const isDownloading = lifecycle.own(new DefaultObservableValue<boolean>(false))
        const downloadFailed = lifecycle.own(new DefaultObservableValue<boolean>(false))
        const switchController = new MutableObservableOption<AbortController>()
        const modelBox = (): Optional<NeuralAmpModelBox> =>
            pointer.targetVertex.mapOr(vertex => asInstanceOf(vertex.box, NeuralAmpModelBox), undefined)
        const updateModel = () => {
            const json = modelBox()?.model.getValue() ?? ""
            const parsed = json.length === 0 ? null : tryCatch(() => NamModel.parse(json))
            model.setValue(isDefined(parsed) && parsed.status === "success" ? parsed.value : null)
        }
        const clearPack = () => {
            packMeta.clear()
            cachedModelIds.clear()
        }
        const updatePackMeta = () => {
            const packId = modelBox()?.packId.getValue() ?? ""
            if (packId.length === 0) {return clearPack()}
            readPackMetaFromId(packId).then(meta => {
                if (!isDefined(meta)) {return clearPack()}
                packMeta.wrap(meta)
                scanCachedModels(packId, meta).then(ids => {
                    cachedModelIds.clear()
                    ids.forEach(id => cachedModelIds.add(id))
                })
            })
        }
        lifecycle.own(pointer.subscribe(() => {
            updateModel()
            updatePackMeta()
        }))
        updateModel()
        updatePackMeta()
        const currentModelId = (): Optional<number> => {
            const meta = packMeta.unwrapOrNull()
            const box = modelBox()
            if (!isDefined(meta) || !isDefined(box)) {return undefined}
            const label = box.label.getValue()
            return meta.models.find(entry => label.endsWith(entry.name))?.id
        }
        const sortedModels = (meta: PackMeta): Array<PackModel> => [...meta.models].sort((entryA, entryB) => {
            const sizeA = SizeOrder.indexOf(entryA.size)
            const sizeB = SizeOrder.indexOf(entryB.size)
            return sizeA !== sizeB ? sizeA - sizeB : entryA.name.localeCompare(entryB.name)
        })
        const switchModel = (entry: PackModel): void => {
            const meta = packMeta.unwrapOrNull()
            if (!isDefined(meta)) {return}
            switchController.ifSome(controller => controller.abort())
            const controller = new AbortController()
            switchController.wrap(controller)
            isDownloading.setValue(true)
            downloadFailed.setValue(false)
            NamTone3000.loadModelFromPack(meta.toneId.toString(), entry.id, entry.name, boxGraph, editing, pointer, meta.title, controller.signal)
                .then(() => {cachedModelIds.add(entry.id)}, error => {
                    if (Errors.isAbort(error)) {return}
                    console.error("Failed to switch model:", error)
                    downloadFailed.setValue(true)
                })
                .finally(() => {
                    if (switchController.unwrapOrNull() === controller) {
                        isDownloading.setValue(false)
                        switchController.clear()
                    }
                })
        }
        const canStep = (direction: -1 | 1): boolean => {
            const meta = packMeta.unwrapOrNull()
            if (!isDefined(meta)) {return false}
            const sorted = sortedModels(meta)
            if (sorted.length === 0) {return false}
            const currentId = currentModelId()
            const currentIndex = isDefined(currentId) ? sorted.findIndex(entry => entry.id === currentId) : -1
            if (currentIndex === -1) {return true}
            return direction === -1 ? currentIndex > 0 : currentIndex < sorted.length - 1
        }
        const step = (direction: -1 | 1): void => {
            const meta = packMeta.unwrapOrNull()
            if (!isDefined(meta)) {return}
            const sorted = sortedModels(meta)
            if (sorted.length === 0) {return}
            const currentId = currentModelId()
            const currentIndex = isDefined(currentId) ? sorted.findIndex(entry => entry.id === currentId) : -1
            const nextIndex = currentIndex === -1 ? (direction === 1 ? 0 : sorted.length - 1) : currentIndex + direction
            if (nextIndex < 0 || nextIndex >= sorted.length) {return}
            switchModel(sorted[nextIndex])
        }
        const menu = (): ReadonlyArray<PluginEditorContext.MenuEntry> => {
            if (isDownloading.getValue()) {return [{label: "Downloading…", selectable: false}]}
            const meta = packMeta.unwrapOrNull()
            if (!isDefined(meta)) {return [{label: "No pack available", selectable: false}]}
            const currentId = currentModelId()
            return sortedModels(meta).map((entry, index, sorted) => ({
                label: entry.name,
                checked: entry.id === currentId,
                icon: cachedModelIds.hasKey(entry.id) ? "Box" : "CloudFolder",
                separatorBefore: index > 0 && entry.size !== sorted[index - 1].size,
                action: () => switchModel(entry)
            }))
        }
        const bind = (labels: Labels): void => {
            lifecycle.own(packMeta.catchupAndSubscribe(observable => labels.pack(observable.unwrapOrNull()?.title)))
            const updateLabel = () => {
                const current = model.getValue()
                const [text, empty] = isDownloading.getValue() ? ["Downloading…", false]
                    : downloadFailed.getValue() ? ["Download failed — re-select pack", true]
                        : isDefined(current) ? [current.metadata?.name ?? "Unknown Model", false] : ["No model loaded", true]
                labels.model({text, empty})
            }
            lifecycle.ownAll(model.subscribe(updateLabel), isDownloading.subscribe(updateLabel), downloadFailed.subscribe(updateLabel))
            updateLabel()
            const updateArrows = () => labels.steps({previous: canStep(-1), next: canStep(1)})
            lifecycle.ownAll(model.subscribe(updateArrows), packMeta.subscribe(updateArrows))
            queueMicrotask(updateArrows)
            const updateLoaded = () => labels.loaded(isDefined(model.getValue()))
            lifecycle.own(model.subscribe(updateLoaded))
            queueMicrotask(updateLoaded)
        }
        return {
            menu, step, bind,
            info: () => {
                const current = model.getValue()
                if (isDefined(current)) {showNamModelDialog(current)}
            },
            tone3000: NamTone3000.browse(boxGraph, editing, pointer),
            local: NamLocal.browse(boxGraph, editing, pointer)
        }
    }
}
