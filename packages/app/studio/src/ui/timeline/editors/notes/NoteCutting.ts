import {Editing, Selection} from "@opendaw/lib-std"
import {ppqn} from "@opendaw/lib-dsp"
import {NoteEventBoxAdapter} from "@opendaw/studio-adapters"

export namespace NoteCutting {
    export const cut = (editing: Editing, selection: Selection<NoteEventBoxAdapter>,
                        note: NoteEventBoxAdapter, position: ppqn): boolean => {
        if (!selection.isSelected(note)) {
            selection.deselectAll()
            selection.select(note)
        }
        const notes = selection.selected().filter(selected => selected.canCut(position))
        if (notes.length === 0) {return false}
        editing.modify(() => selection.select(...notes.flatMap(selected => selected.cut(position))))
        return true
    }
}
