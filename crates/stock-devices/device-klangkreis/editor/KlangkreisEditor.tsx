import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {MachineStrip} from "../../step-machine/editor/MachineStrip"
import {KlangkreisActions} from "./KlangkreisActions"
import {KlangkreisButtons} from "./KlangkreisButtons"
import {KlangkreisHelp} from "./KlangkreisHelp"
import {KlangkreisKnobs} from "./KlangkreisKnobs"
import {KlangkreisMachine} from "./KlangkreisMachine"
import {KlangkreisSurface} from "./KlangkreisSurface"
import {KlangkreisVoices} from "./KlangkreisVoices"

// the device, its window shows the bowls
export default (context: PluginEditorContext): HTMLElement => {
    const machine = new KlangkreisMachine(context)
    const voice = () => KlangkreisVoices.All[machine.voice.getValue()]
    return MachineStrip(context, {
        name: "Klangkreis",
        groups: () => [["KLANG", KlangkreisKnobs.Sound], [voice().name.toUpperCase(), KlangkreisKnobs.ofVoice(voice())], ["", KlangkreisKnobs.Room]],
        regroup: machine.voice,
        display: machine.display.text,
        menu: {label: "Abläufe", entries: () => KlangkreisActions.entries(context)},
        help: KlangkreisHelp,
        open: () => context.ui.window({title: "Klangkreis", icon: "Bell", width: 1040, height: 640}, windowed => KlangkreisSurface.create(windowed)),
        buttons: KlangkreisButtons.create(context, machine, true),
        keys: machine.keys.element
    })
}
