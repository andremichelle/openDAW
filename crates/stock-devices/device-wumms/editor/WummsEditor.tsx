import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {MachineStrip} from "../../step-machine/editor/MachineStrip"
import {WummsActions} from "./WummsActions"
import {WummsButtons} from "./WummsButtons"
import {WummsHelp} from "./WummsHelp"
import {WummsHints} from "./WummsHints"
import {WummsMachine} from "./WummsMachine"
import {WummsPlayer} from "./WummsSounds"
import {WummsSurface} from "./WummsSurface"

// the device, its window shows the machine as a whole
export default (context: PluginEditorContext): HTMLElement => {
    const machine = new WummsMachine(context)
    return MachineStrip(context, {
        name: "Wumms",
        groups: () => [
            ["", ["drive", "tone"]], ["PULSE", ["pulseColour", "pulseLevel"]], ["AMP", ["attack", "decay"]],
            ["RESONATOR", ["pitch", "bend", "time"]], ["", ["accent", "swing", "volume"]]
        ],
        display: machine.display.text,
        hints: WummsHints,
        sounds: WummsPlayer,
        menu: {label: "Beats", entries: () => WummsActions.entries(context)},
        pattern: () => WummsActions.pattern(context),
        help: WummsHelp,
        open: () => context.ui.window({title: "Wumms", icon: "DrumSet", width: 1040, height: 600}, windowed => WummsSurface.create(windowed)),
        buttons: WummsButtons.create(context, machine, true),
        keys: machine.keys.element
    })
}
