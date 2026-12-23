import {BoxSchema} from "@opendaw/lib-box-forge"
import {Pointers} from "@opendaw/studio-enums"

export const AudioNoteBox: BoxSchema<Pointers> = {
    type: "box",
    class: {
        name: "AudioNoteBox",
        fields: {
            1: {type: "pointer", name: "owner", pointerType: Pointers.AudioNotes, mandatory: true},
            2: {type: "float32", name: "position", constraints: "non-negative", unit: "seconds"}, // in the source file
            3: {type: "float32", name: "duration", constraints: "non-negative", unit: "seconds"},
            4: {
                type: "float32", name: "pitch",
                constraints: {min: -24.0, max: 24.0, scaling: "linear"}, unit: "st", value: 0.0
            },
            5: {type: "float32", name: "detected", constraints: "non-negative", unit: "midi"} // 0 when unknown
        }
    }, pointerRules: {accepts: [Pointers.Selection], mandatory: false}
}
