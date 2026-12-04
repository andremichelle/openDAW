import css from "./SoundfontControls.sass?inline"
import {Editing, int, Lifecycle, Option, Terminator, UUID} from "@opendaw/lib-std"
import {createElement} from "@opendaw/lib-jsx"
import {Html} from "@opendaw/lib-dom"
import {BoxGraph, Int32Field, PointerField} from "@opendaw/lib-box"
import {SoundfontFileBox} from "@opendaw/studio-boxes"
import {IconSymbol} from "@opendaw/studio-enums"
import {Soundfont, SoundfontBank, SoundfontChoice} from "@opendaw/studio-adapters"
import {MenuItem} from "@opendaw/studio-core"
import {StudioService} from "@/service/StudioService"
import {MenuButton} from "@/ui/components/MenuButton"
import {Icon} from "@/ui/components/Icon"
import {FlexSpacer} from "@/ui/components/FlexSpacer"

const className = Html.adoptStyleSheet(css, "SoundfontControls")

// The studio's soundfont of a file pointer: the stock and local library, import, and the preset at an index
export namespace SoundfontControls {
    export const create = (lifecycle: Lifecycle, service: StudioService, boxGraph: BoxGraph, editing: Editing,
                           file: PointerField, presetIndex: Int32Field): HTMLElement => {
        const choice = lifecycle.own(new SoundfontChoice(service.project.soundfontManager, file, presetIndex))
        const labelSoundfontName: HTMLElement = <span/>
        const labelPresetName: HTMLElement = <span data-index="1"/>
        const loaderLifecycle = lifecycle.own(new Terminator())
        lifecycle.ownAll(
            choice.loader.catchupAndSubscribe(optLoader => {
                loaderLifecycle.terminate()
                optLoader.ifSome(loader => {
                    if (loader.soundfont.isEmpty()) {
                        labelSoundfontName.textContent = "Loading..."
                    }
                    loaderLifecycle.own(loader.subscribe(state => {
                        if (state.type === "progress") {
                            labelSoundfontName.textContent = `Loading... ${Math.round(state.progress * 100)}%`
                        }
                    }))
                })
            }),
            choice.soundfont.catchupAndSubscribe(optSoundfont => labelSoundfontName.textContent = optSoundfont
                .mapOr(soundfont => soundfont.metaData.name, "No Soundfont")),
            choice.preset.catchupAndSubscribe(optPreset => optPreset.match({
                none: () => {
                    labelPresetName.textContent = "No Preset"
                    labelPresetName.dataset["index"] = ""
                },
                some: preset => {
                    labelPresetName.textContent = preset.header.name
                    labelPresetName.dataset["index"] = `#${presetIndex.getValue() + 1}`
                }
            }))
        )
        const applySoundfont = (soundfont: Soundfont): void => {
            const uuid = UUID.parse(soundfont.uuid)
            editing.modify(() => {
                const targetVertex = file.targetVertex.unwrapOrNull()
                const fileBox = boxGraph.findBox(uuid).unwrapOrElse(() =>
                    SoundfontFileBox.create(boxGraph, uuid, box => box.fileName.setValue(soundfont.name)))
                presetIndex.setValue(0)
                file.refer(fileBox)
                if (targetVertex?.box.isValid() === false) {
                    targetVertex.box.delete()
                }
            })
        }
        const populateMenu = (scope: Option<ReadonlyArray<Soundfont>>): ReadonlyArray<MenuItem> => scope.match({
            none: () => [MenuItem.default({label: "Could not load library", selectable: false})],
            some: list => list.map((soundfont: Soundfont) => MenuItem.default({
                label: soundfont.name,
                checked: file.targetAddress.match({
                    none: () => false,
                    some: ({uuid}) => UUID.toString(uuid) === soundfont.uuid
                })
            }).setTriggerProcedure(() => applySoundfont(soundfont)))
        })
        const presetCount: HTMLElement = <h1>Preset</h1>
        lifecycle.own(choice.soundfont.catchupAndSubscribe(optSoundfont =>
            presetCount.dataset["count"] = optSoundfont.match({
                none: () => "",
                some: soundfont => `(${soundfont.presets.length})`
            })))
        return (
            <div className={className}>
                <FlexSpacer pixels={2}/>
                <header>
                    <Icon symbol={IconSymbol.Book}/>
                    <h1>Soundfont</h1>
                </header>
                <div className="label">
                    <MenuButton root={MenuItem.root().setRuntimeChildrenProcedure(parent => {
                        parent.addMenuItem(
                            MenuItem.default({
                                label: "Stock",
                                icon: IconSymbol.CloudFolder,
                                selectable: service.soundfontService.remote.mapOr(list => list.length > 0, false)
                            }).setRuntimeChildrenProcedure(parent => parent
                                .addMenuItem(...populateMenu(service.soundfontService.remote))),
                            MenuItem.default({
                                label: "Local",
                                icon: IconSymbol.UserFolder,
                                selectable: service.soundfontService.local.mapOr(list => list.length > 0, false)
                            }).setRuntimeChildrenProcedure(parent => parent
                                .addMenuItem(...populateMenu(service.soundfontService.local))),
                            MenuItem.default({label: "Import Soundfont...", separatorBefore: true})
                                .setTriggerProcedure(async () => {
                                    const soundfonts = await service.soundfontService.browse(false)
                                    if (soundfonts.length > 0) {applySoundfont(soundfonts[0])}
                                })
                        )
                    })}>
                        {labelSoundfontName}
                    </MenuButton>
                </div>
                <FlexSpacer pixels={4}/>
                <header>
                    <Icon symbol={IconSymbol.Piano}/>
                    {presetCount}
                </header>
                <div className="label">
                    <MenuButton root={MenuItem.root().setRuntimeChildrenProcedure(parent => parent.addMenuItem(
                        ...choice.soundfont.mapOr(soundfont => soundfont.presets
                                .map((preset: SoundfontBank.Preset, index: int) => MenuItem.default({
                                    label: `#${index + 1} ${preset.header.name}`,
                                    checked: presetIndex.getValue() === index
                                }).setTriggerProcedure(() => editing.modify(() => presetIndex.setValue(index)))),
                            [MenuItem.default({label: "No soundfonts available"})])
                    ))}>
                        {labelPresetName}
                    </MenuButton>
                </div>
            </div>
        )
    }
}
