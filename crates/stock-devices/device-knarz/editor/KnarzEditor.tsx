import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {MachineStrip} from "../../step-machine/editor/MachineStrip"
import {KnarzActions} from "./KnarzActions"
import {KnarzButtons} from "./KnarzButtons"
import {KnarzHelp} from "./KnarzHelp"
import {KnarzMachine} from "./KnarzMachine"
import {KnarzSurface} from "./KnarzSurface"

// the device, its window shows the machine as a whole
export default (context: PluginEditorContext): HTMLElement => {
    const machine = new KnarzMachine(context)
    return MachineStrip(context, {
        name: "Knarz",
        groups: () => [
            ["", ["octave"]], ["VCF", ["peak", "cutoff"]], ["LFO", ["lfoRate", "lfoInt"]], ["EG", ["attack", "decay", "egInt"]],
            ["VCO", ["pitch1", "pitch2", "pitch3"]], ["", ["volume"]]
        ],
        display: machine.display.text,
        menu: {label: "Lines", entries: () => KnarzActions.entries(context)},
        pattern: () => KnarzActions.pattern(context),
        help: KnarzHelp,
        open: () => context.ui.window({title: "Knarz", icon: "Sawtooth", width: 1040, height: 600}, windowed => KnarzSurface.create(windowed)),
        buttons: KnarzButtons.create(context, machine, true),
        keys: machine.keys.element
    })
}
