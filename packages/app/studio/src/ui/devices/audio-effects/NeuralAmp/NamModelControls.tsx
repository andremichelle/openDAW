import css from "./NamModelControls.sass?inline"
import {
    asInstanceOf,
    DefaultObservableValue,
    Editing,
    Errors,
    isDefined,
    Lifecycle,
    MutableObservableOption,
    Nullable,
    Optional,
    SortedSet,
    tryCatch
} from "@opendaw/lib-std"
import {createElement} from "@opendaw/lib-jsx"
import {Html} from "@opendaw/lib-dom"
import {BoxGraph, PointerField} from "@opendaw/lib-box"
import {NeuralAmpModelBox} from "@opendaw/studio-boxes"
import {Colors, IconSymbol} from "@opendaw/studio-enums"
import {MenuItem} from "@opendaw/studio-core"
import {NamModel} from "@opendaw/nam-wasm"
import {Button} from "@/ui/components/Button"
import {Icon} from "@/ui/components/Icon"
import {MenuButton} from "@/ui/components/MenuButton"
import {showNamModelDialog} from "./NamModelDialog"
import {NamLocal} from "./NamLocal"
import {NamTone3000, PackMeta, readPackMetaFromId, scanCachedModels} from "./NamTone3000"

const className = Html.adoptStyleSheet(css, "NamModelControls")

const SizeOrder: ReadonlyArray<string> = ["standard", "lite", "feather", "nano", "custom"]

type PackModel = PackMeta["models"][number]

// The studio's Neural Amp Modeler model of a pointer: browse TONE3000 or the hard drive, step through the pack's models
export namespace NamModelControls {
    export const create = (lifecycle: Lifecycle, boxGraph: BoxGraph, editing: Editing, pointer: PointerField): HTMLElement => {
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
        const stepModel = (direction: -1 | 1): void => {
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
        const modelMenuRoot = MenuItem.root().setRuntimeChildrenProcedure(parent => {
            if (isDownloading.getValue()) {
                parent.addMenuItem(MenuItem.default({label: "Downloading…", selectable: false}))
                return
            }
            const meta = packMeta.unwrapOrNull()
            if (!isDefined(meta)) {
                parent.addMenuItem(MenuItem.default({label: "No pack available", selectable: false}))
                return
            }
            const currentId = currentModelId()
            sortedModels(meta).forEach((entry, index, sorted) => parent.addMenuItem(MenuItem.default({
                label: entry.name,
                checked: entry.id === currentId,
                icon: cachedModelIds.hasKey(entry.id) ? IconSymbol.Box : IconSymbol.CloudFolder,
                separatorBefore: index > 0 && entry.size !== sorted[index - 1].size
            }).setTriggerProcedure(() => switchModel(entry))))
        })
        const packName: HTMLSpanElement = <span className="pack-name"/>
        lifecycle.own(packMeta.catchupAndSubscribe(observable => {
            const meta = observable.unwrapOrNull()
            packName.textContent = isDefined(meta) ? meta.title : "N/A"
            packName.classList.toggle("empty", !isDefined(meta))
        }))
        const modelLabel: HTMLSpanElement = <span className="model-label"/>
        const updateLabel = () => {
            const current = model.getValue()
            const [text, empty] = isDownloading.getValue() ? ["Downloading…", false]
                : downloadFailed.getValue() ? ["Download failed — re-select pack", true]
                    : isDefined(current) ? [current.metadata?.name ?? "Unknown Model", false] : ["No model loaded", true]
            modelLabel.textContent = text
            modelLabel.classList.toggle("empty", empty)
        }
        lifecycle.ownAll(model.subscribe(updateLabel), isDownloading.subscribe(updateLabel), downloadFailed.subscribe(updateLabel))
        updateLabel()
        const previous: HTMLButtonElement = <button className="step-arrow" onclick={() => stepModel(-1)}>&#9650;</button>
        const next: HTMLButtonElement = <button className="step-arrow" onclick={() => stepModel(1)}>&#9660;</button>
        const updateArrows = () => {
            previous.classList.toggle("disabled", !canStep(-1))
            next.classList.toggle("disabled", !canStep(1))
        }
        lifecycle.ownAll(model.subscribe(updateArrows), packMeta.subscribe(updateArrows))
        queueMicrotask(updateArrows)
        const modelRow: HTMLDivElement = (
            <div className="model-row">
                <MenuButton root={modelMenuRoot}
                            appearance={{framed: true, color: Colors.shadow, activeColor: Colors.white}}
                            stretch={true}>{modelLabel}</MenuButton>
                <div className="step-arrows">{previous}{next}</div>
                <Button lifecycle={lifecycle}
                        onClick={() => {
                            const current = model.getValue()
                            if (isDefined(current)) {showNamModelDialog(current)}
                        }}
                        appearance={{framed: true, cursor: "pointer", color: Colors.shadow, activeColor: Colors.white}}>
                    <Icon symbol={IconSymbol.Info}/>
                </Button>
            </div>
        )
        const updateInfoColor = () => modelRow.style.setProperty("--color",
            isDefined(model.getValue()) ? Colors.blue.toString() : Colors.shadow.toString())
        lifecycle.own(model.subscribe(updateInfoColor))
        queueMicrotask(updateInfoColor)
        return (
            <div className={className}>
                <div className="browse-row">
                    <Button lifecycle={lifecycle}
                            onClick={NamTone3000.browse(boxGraph, editing, pointer)}
                            appearance={{
                                framed: true, landscape: false, cursor: "pointer", color: Colors.shadow,
                                activeColor: Colors.white, tooltip: "Browse tone3000.com"
                            }}
                            className="tone3000-button">
                        <img src="images/tone3000.svg" alt="tone3000 logo"/>
                    </Button>
                    <Button lifecycle={lifecycle}
                            onClick={NamLocal.browse(boxGraph, editing, pointer)}
                            appearance={{
                                framed: true, cursor: "pointer", color: Colors.shadow,
                                activeColor: Colors.white, tooltip: "Browse local hard-drive"
                            }}>
                        <Icon symbol={IconSymbol.Browse}/>
                    </Button>
                    <div className="pack-label">
                        <span className="pack-header">Tone3000 Pack</span>
                        {packName}
                    </div>
                </div>
                {modelRow}
            </div>
        )
    }
}
