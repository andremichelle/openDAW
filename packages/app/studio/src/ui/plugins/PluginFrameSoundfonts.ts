import {Func, Option, Optional, Procedure, Terminable} from "@opendaw/lib-std"
import {Field, Int32Field, PointerField} from "@opendaw/lib-box"
import {PluginDevices, PluginEditorContext, SoundfontChoice} from "@opendaw/studio-adapters"
import {FrameProtocol} from "@opendaw/plugin-frame"
import {StudioService} from "@/service/StudioService"
import {PluginEditorMenus} from "@/ui/plugins/PluginEditorMenus"
import {PluginFramePanels} from "@/ui/plugins/PluginFramePanels"
import {SoundfontControls} from "@/ui/plugins/soundfont/SoundfontControls"
import {SoundfontMenus} from "@/ui/plugins/soundfont/SoundfontMenus"

type Panel = {
    readonly key: string
    readonly file: PointerField
    readonly presetIndex: Int32Field
    readonly choice: SoundfontChoice
    readonly labels: { soundfont: string, preset: Optional<{ readonly name: string, readonly index: number }>, count: Optional<number> }
}

// The soundfont panels a frame shows: the studio loads the soundfont, sends labels and menus, and runs the choices
export class PluginFrameSoundfonts implements Terminable {
    readonly #service: StudioService
    readonly #fieldAt: Func<string, Option<Field>>
    readonly #panels: PluginFramePanels<Panel>

    constructor(service: StudioService,
                send: Procedure<FrameProtocol.HostMessage>,
                fieldAt: Func<string, Option<Field>>) {
        this.#service = service
        this.#fieldAt = fieldAt
        this.#panels = new PluginFramePanels(send)
    }

    // false for any other message
    receive(message: FrameProtocol.FrameMessage): boolean {
        switch (message.type) {
            case "soundfont-watch": {
                const {key, preset, watch} = message
                this.#panels.watch(key, watch, lifecycle => {
                    const file = this.#fieldAt(key).flatMap(field =>
                        field instanceof PointerField && PluginDevices.isSoundfontFile(field) ? Option.wrap(field) : Option.None)
                    const presetIndex = this.#fieldAt(preset).flatMap(field => field instanceof Int32Field ? Option.wrap(field) : Option.None)
                    return file.flatMap(soundfont => presetIndex.map(index => {
                        const choice = lifecycle.own(new SoundfontChoice(this.#service.project.soundfontManager, soundfont, index))
                        const panel: Panel = {
                            key, file: soundfont, presetIndex: index, choice,
                            labels: {soundfont: "", preset: undefined, count: undefined}
                        }
                        SoundfontControls.observe(lifecycle, choice, panel.presetIndex, {
                            soundfont: text => panel.labels.soundfont = text,
                            preset: value => panel.labels.preset = value,
                            count: value => panel.labels.count = value
                        })
                        return panel
                    }))
                })
                return true
            }
            case "soundfont-choose":
                this.#panels.get(message.key).ifSome(panel => PluginEditorMenus.pick(message.menu === "presets"
                    ? this.#presets(panel) : this.#soundfonts(panel), message.choice))
                return true
            default:
                return false
        }
    }

    // each panel's labels and menus, sent when they changed
    send(): void {
        this.#panels.send(panel => ({
            type: "soundfont-state", key: panel.key, ...panel.labels,
            soundfonts: PluginEditorMenus.dataOf(this.#soundfonts(panel)),
            presets: PluginEditorMenus.dataOf(this.#presets(panel))
        }))
    }

    terminate(): void {this.#panels.terminate()}

    #soundfonts({file, presetIndex}: Panel): ReadonlyArray<PluginEditorContext.MenuEntry> {
        const {project} = this.#service
        return SoundfontMenus.soundfonts(this.#service, project.boxGraph, project.editing, file, presetIndex)
    }

    #presets({choice, presetIndex}: Panel): ReadonlyArray<PluginEditorContext.MenuEntry> {return SoundfontMenus.presets(choice, this.#service.project.editing, presetIndex)}
}
