import {BoxSchema, deprecated} from "@opendaw/lib-box-forge"
import {MaxTrackHeight, Pointers} from "@opendaw/studio-enums"
import {IndexConstraints} from "../Defaults"

export const TrackBox: BoxSchema<Pointers> = {
    type: "box",
    class: {
        name: "TrackBox",
        fields: {
            1: {type: "pointer", name: "tracks", pointerType: Pointers.TrackCollection, mandatory: true},
            2: {type: "pointer", name: "target", pointerType: Pointers.Automation, mandatory: true},
            3: {type: "field", name: "regions", pointerRules: {accepts: [Pointers.RegionCollection], mandatory: false}},
            4: {type: "field", name: "clips", pointerRules: {accepts: [Pointers.ClipCollection], mandatory: false}},
            10: {type: "int32", name: "index", ...IndexConstraints},
            11: {
                type: "int32", name: "type", constraints: {
                    values: [0, 1, 2, 3] // TrackType
                }, unit: ""
            },
            20: {type: "boolean", name: "enabled", value: true},
            30: {type: "boolean", name: "exclude-piano-mode", value: false},
            40: {type: "int32", name: "value-steps", value: 0, constraints: "non-negative", unit: ""},
            50: {type: "int32", name: "region-hue", value: -1, constraints: {min: -1, max: 360}, unit: "°"}, // -1: track type default
            31: {type: "int32", name: "height", value: 0, constraints: {min: 0, max: MaxTrackHeight}, unit: "px", deprecated} // per user: ViewStateBox
        }
    }, pointerRules: {accepts: [Pointers.Selection, Pointers.PianoMode, Pointers.MetaData, Pointers.ViewState], mandatory: false}
}