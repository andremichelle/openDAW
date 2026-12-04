import {Func, isDefined, Option, Optional, Procedure, Terminable, Terminator} from "@opendaw/lib-std"
import {Field, Int32Field, PointerField} from "@opendaw/lib-box"
import {PluginDevices, PluginEditorContext, SoundfontChoice} from "@opendaw/studio-adapters"
import {FrameProtocol} from "@opendaw/plugin-frame"
import {StudioService} from "@/service/StudioService"
import {PluginEditorMenus} from "@/ui/devices/PluginEditorMenus"
import {SoundfontControls} from "@/ui/devices/instruments/Soundfont/SoundfontControls"
import {SoundfontMenus} from "@/ui/devices/instruments/Soundfont/SoundfontMenus"

type Panel = {
    readonly file: PointerField
    readonly presetIndex: Int32Field
    readonly choice: SoundfontChoice
    readonly lifecycle: Terminator
    readonly labels: { soundfont: string, preset: Optional<{ readonly name: string, readonly index: number }>, count: Optional<number> }
    sent: string
}

// The soundfont panels a frame shows: the studio loads the soundfont, sends labels and menus, and runs the choices
export class PluginFrameSoundfonts implements Terminable {
    static readonly #MAX_PANELS = 8

    readonly #service: StudioService
    readonly #send: Procedure<FrameProtocol.HostMessage>
    readonly #fieldAt: Func<string, Option<Field>>
    readonly #panels: Map<string, Panel>

    constructor(service: StudioService,
                send: Procedure<FrameProtocol.HostMessage>,
                fieldAt: Func<string, Option<Field>>) {
        this.#service = service
        this.#send = send
        this.#fieldAt = fieldAt
        this.#panels = new Map()
    }

    // false for any other message
    receive(message: FrameProtocol.FrameMessage): boolean {
        switch (message.type) {
            case "soundfont-watch": {
                const {key, preset, watch} = message
                if (!watch) {
                    this.#panels.get(key)?.lifecycle.terminate()
                    this.#panels.delete(key)
                    return true
                }
                if (this.#panels.has(key) || this.#panels.size >= PluginFrameSoundfonts.#MAX_PANELS) {return true}
                const file = this.#fieldAt(key).flatMap(field =>
                    field instanceof PointerField && PluginDevices.isSoundfontFile(field) ? Option.wrap(field) : Option.None)
                const presetIndex = this.#fieldAt(preset).flatMap(field => field instanceof Int32Field ? Option.wrap(field) : Option.None)
                if (file.isEmpty() || presetIndex.isEmpty()) {return true}
                const lifecycle = new Terminator()
                const choice = lifecycle.own(new SoundfontChoice(this.#service.project.soundfontManager,
                    file.unwrap("file"), presetIndex.unwrap("presetIndex")))
                const panel: Panel = {
                    file: file.unwrap("file"), presetIndex: presetIndex.unwrap("presetIndex"), choice, lifecycle,
                    labels: {soundfont: "", preset: undefined, count: undefined}, sent: ""
                }
                SoundfontControls.observe(lifecycle, choice, panel.presetIndex, {
                    soundfont: text => panel.labels.soundfont = text,
                    preset: value => panel.labels.preset = value,
                    count: value => panel.labels.count = value
                })
                this.#panels.set(key, panel)
                return true
            }
            case "soundfont-choose": {
                const panel = this.#panels.get(message.key)
                if (!isDefined(panel)) {return true}
                PluginEditorMenus.pick(message.menu === "presets" ? this.#presets(panel) : this.#soundfonts(panel), message.choice)
                return true
            }
            default:
                return false
        }
    }

    // each panel's labels and menus, sent when they changed
    send(): void {
        this.#panels.forEach((panel, key) => {
            const state: FrameProtocol.HostMessage = {
                type: "soundfont-state", key, ...panel.labels,
                soundfonts: PluginEditorMenus.dataOf(this.#soundfonts(panel)),
                presets: PluginEditorMenus.dataOf(this.#presets(panel))
            }
            const json = JSON.stringify(state)
            if (json === panel.sent) {return}
            panel.sent = json
            this.#send(state)
        })
    }

    terminate(): void {
        this.#panels.forEach(panel => panel.lifecycle.terminate())
        this.#panels.clear()
    }

    #soundfonts({file, presetIndex}: Panel): ReadonlyArray<PluginEditorContext.MenuEntry> {
        const {project} = this.#service
        return SoundfontMenus.soundfonts(this.#service, project.boxGraph, project.editing, file, presetIndex)
    }

    #presets({choice, presetIndex}: Panel): ReadonlyArray<PluginEditorContext.MenuEntry> {return SoundfontMenus.presets(choice, this.#service.project.editing, presetIndex)}
}
