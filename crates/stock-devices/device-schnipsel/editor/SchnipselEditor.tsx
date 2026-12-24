import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {MachineStrip} from "../../step-machine/editor/MachineStrip"
import {SchnipselActions} from "./SchnipselActions"
import {SchnipselButtons} from "./SchnipselButtons"
import {SchnipselHelp} from "./SchnipselHelp"
import {SchnipselHints} from "./SchnipselHints"
import {SchnipselMachine} from "./SchnipselMachine"
import {SchnipselPattern} from "./SchnipselPattern"
import {SchnipselSurface} from "./SchnipselSurface"

// the device, its window shows the machine as a whole
export default (context: PluginEditorContext): HTMLElement => {
    const machine = new SchnipselMachine(context)
    const part = SchnipselPattern.selected(context)
    const knob = (name: string, label: string) => [SchnipselPattern.nameOf(part.getValue(), name), label] as const
    return MachineStrip(context, {
        name: "Schnipsel",
        groups: () => [
            [`PART ${part.getValue() + 1}`, [[...knob("Sample", "Sample"), SchnipselPattern.SampleGuide], knob("Start", "Start"), knob("Length", "Length"), knob("HiCut", "Hi Cut")]],
            ["PITCH", [knob("Speed", "Speed"), knob("PitchInt", "EG Int"), knob("PitchAttack", "Attack"), knob("PitchDecay", "Decay")]],
            ["AMP", [knob("Level", "Level"), knob("Pan", "Pan"), knob("Attack", "Attack"), knob("Decay", "Decay")]]
        ],
        regroup: part,
        display: machine.display.text,
        hints: SchnipselHints,
        menu: {label: "Beats", entries: () => SchnipselActions.entries(context)},
        pattern: () => SchnipselActions.pattern(context),
        help: SchnipselHelp,
        open: () => context.ui.window({title: "Schnipsel", icon: "DrumSet", width: 1040, height: 600}, windowed => SchnipselSurface.create(windowed)),
        buttons: SchnipselButtons.create(context, machine, true),
        keys: machine.keys.element
    })
}
