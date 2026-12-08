import {Editing, int, Option, UUID} from "@opendaw/lib-std"
import {BoxGraph, Int32Field, PointerField} from "@opendaw/lib-box"
import {SoundfontFileBox} from "@opendaw/studio-boxes"
import {PluginEditorContext, Soundfont, SoundfontBank, SoundfontChoice} from "@opendaw/studio-adapters"
import {StudioService} from "@/service/StudioService"

// The soundfont panel's two menus: the stock and local library with import, and the presets of the chosen soundfont
export namespace SoundfontMenus {
    export const soundfonts = (service: StudioService, boxGraph: BoxGraph, editing: Editing,
                               file: PointerField, presetIndex: Int32Field): ReadonlyArray<PluginEditorContext.MenuEntry> => {
        const apply = (soundfont: Soundfont): void => {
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
        const listOf = (scope: Option<ReadonlyArray<Soundfont>>): ReadonlyArray<PluginEditorContext.MenuEntry> => scope.match<ReadonlyArray<PluginEditorContext.MenuEntry>>({
            none: () => [{label: "Could not load library", selectable: false}],
            some: list => list.map((soundfont: Soundfont): PluginEditorContext.MenuEntry => ({
                label: soundfont.name,
                checked: file.targetAddress.match({
                    none: () => false,
                    some: ({uuid}) => UUID.toString(uuid) === soundfont.uuid
                }),
                action: () => apply(soundfont)
            }))
        })
        const {soundfontService} = service
        return [
            {
                label: "Stock", icon: "CloudFolder", selectable: soundfontService.remote.mapOr(list => list.length > 0, false),
                children: () => listOf(soundfontService.remote)
            },
            {
                label: "Local", icon: "UserFolder", selectable: soundfontService.local.mapOr(list => list.length > 0, false),
                children: () => listOf(soundfontService.local)
            },
            {
                label: "Import Soundfont...", separatorBefore: true,
                action: async () => {
                    const imported = await soundfontService.browse(false)
                    if (imported.length > 0) {apply(imported[0])}
                }
            }
        ]
    }

    export const presets = (choice: SoundfontChoice, editing: Editing,
                            presetIndex: Int32Field): ReadonlyArray<PluginEditorContext.MenuEntry> =>
        choice.soundfont.mapOr<ReadonlyArray<PluginEditorContext.MenuEntry>>(soundfont => soundfont.presets
            .map((preset: SoundfontBank.Preset, index: int): PluginEditorContext.MenuEntry => ({
                label: `#${index + 1} ${preset.header.name}`,
                checked: presetIndex.getValue() === index,
                action: () => {editing.modify(() => presetIndex.setValue(index))}
            })), [{label: "No soundfonts available"}])
}
