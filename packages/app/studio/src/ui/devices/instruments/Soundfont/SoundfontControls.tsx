import {Editing, Lifecycle, Terminator} from "@opendaw/lib-std"
import {BoxGraph, Int32Field, PointerField} from "@opendaw/lib-box"
import {SoundfontChoice} from "@opendaw/studio-adapters"
import {SoundfontControls as SoundfontControlsView} from "@opendaw/plugin-ui"
import {StudioService} from "@/service/StudioService"
import {MenuToggle} from "@/ui/components/MenuToggle"
import {PluginEditorMenus} from "@/ui/devices/PluginEditorMenus"
import {SoundfontMenus} from "@/ui/devices/instruments/Soundfont/SoundfontMenus"

// The studio's soundfont of a file pointer: the stock and local library, import, and the preset at an index
export namespace SoundfontControls {
    export type Labels = Omit<SoundfontControlsView.View, "element">

    export const create = (lifecycle: Lifecycle, service: StudioService, boxGraph: BoxGraph, editing: Editing,
                           file: PointerField, presetIndex: Int32Field): HTMLElement => {
        const choice = lifecycle.own(new SoundfontChoice(service.project.soundfontManager, file, presetIndex))
        const noShortcut = () => undefined
        const soundfontMenu = PluginEditorMenus.rootOf(() => SoundfontMenus.soundfonts(service, boxGraph, editing, file, presetIndex), noShortcut)
        const presetMenu = PluginEditorMenus.rootOf(() => SoundfontMenus.presets(choice, editing, presetIndex), noShortcut)
        const view = SoundfontControlsView.create({
            soundfont: button => MenuToggle.install(button, soundfontMenu),
            preset: button => MenuToggle.install(button, presetMenu)
        })
        observe(lifecycle, choice, presetIndex, view)
        return view.element
    }

    // the soundfont's name or loading progress, the preset and the number of presets
    export const observe = (lifecycle: Lifecycle, choice: SoundfontChoice, presetIndex: Int32Field, labels: Labels): void => {
        const loaderLifecycle = lifecycle.own(new Terminator())
        lifecycle.ownAll(
            choice.loader.catchupAndSubscribe(optLoader => {
                loaderLifecycle.terminate()
                optLoader.ifSome(loader => {
                    if (loader.soundfont.isEmpty()) {
                        labels.soundfont("Loading...")
                    }
                    loaderLifecycle.own(loader.subscribe(state => {
                        if (state.type === "progress") {
                            labels.soundfont(`Loading... ${Math.round(state.progress * 100)}%`)
                        }
                    }))
                })
            }),
            choice.soundfont.catchupAndSubscribe(optSoundfont => labels.soundfont(optSoundfont
                .mapOr(soundfont => soundfont.metaData.name, "No Soundfont"))),
            choice.preset.catchupAndSubscribe(optPreset => labels.preset(optPreset
                .mapOr(preset => ({name: preset.header.name, index: presetIndex.getValue()}), undefined))),
            choice.soundfont.catchupAndSubscribe(optSoundfont => labels.count(optSoundfont
                .mapOr(soundfont => soundfont.presets.length, undefined)))
        )
    }
}
