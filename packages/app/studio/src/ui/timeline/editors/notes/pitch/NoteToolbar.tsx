import css from "./NoteToolbar.sass?inline"
import {Lifecycle} from "@opendaw/lib-std"
import {createElement} from "@opendaw/lib-jsx"
import {Html} from "@opendaw/lib-dom"
import {Colors, IconSymbol} from "@opendaw/studio-enums"
import {Button, Checkbox} from "@opendaw/plugin-ui"
import {Icon} from "@/ui/components/Icon.tsx"
import {NoteTools} from "@/ui/timeline/editors/notes/NoteTools"
import {PitchPositioner} from "@/ui/timeline/editors/notes/pitch/PitchPositioner.ts"

const className = Html.adoptStyleSheet(css, "NoteToolbar")

const HeightStep = 4

type Construct = {
    lifecycle: Lifecycle
    positioner: PitchPositioner
}

export const NoteToolbar = ({lifecycle, positioner}: Construct) => (
    <div className={className}>
        <Checkbox lifecycle={lifecycle} model={NoteTools.drawing}
                  appearance={{
                      framed: true, color: Colors.dark, activeColor: Colors.orange,
                      tooltip: "Tap sets a note, drag makes it longer, tap on a note removes it"
                  }}>
            <Icon symbol={IconSymbol.Pencil}/> Draw
        </Checkbox>
        <Checkbox lifecycle={lifecycle} model={NoteTools.folded}
                  appearance={{
                      framed: true, color: Colors.dark, activeColor: Colors.blue,
                      tooltip: "Show only the rows that hold notes"
                  }}>
            <Icon symbol={IconSymbol.Fold}/> Fold
        </Checkbox>
        <Button lifecycle={lifecycle} onClick={() => positioner.noteHeight -= HeightStep}
                appearance={{framed: true, color: Colors.dark, tooltip: "Lower rows"}}>−</Button>
        <Button lifecycle={lifecycle} onClick={() => positioner.noteHeight += HeightStep}
                appearance={{framed: true, color: Colors.dark, tooltip: "Higher rows"}}>+</Button>
    </div>
)
