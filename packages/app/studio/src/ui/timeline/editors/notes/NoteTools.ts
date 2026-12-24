import {DefaultObservableValue} from "@opendaw/lib-std"

// the switches of the piano roll, kept while another region is opened
export namespace NoteTools {
    /** A tap sets a note and a tap on a note removes it. The start for fingers, a mouse has its double click. */
    export const drawing = new DefaultObservableValue(matchMedia("(pointer: coarse)").matches)
    /** only the rows that hold notes */
    export const folded = new DefaultObservableValue(false)
}
