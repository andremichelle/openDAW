import {asInstanceOf, Option} from "@opendaw/lib-std"
import {BooleanField, Int32Field, PlaceholderBox, PointerField, StringField} from "@opendaw/lib-box"
import {PluginRefBox} from "@opendaw/studio-boxes"
import {Pointers} from "@opendaw/studio-enums"

// The fields every device of a kind shares, read from a missing plugin's placeholder.
export namespace PlaceholderFields {
    export const label = (box: PlaceholderBox): StringField => asInstanceOf(box.field("label").unwrap("label"), StringField)
    export const enabled = (box: PlaceholderBox): BooleanField => asInstanceOf(box.field("enabled").unwrap("enabled"), BooleanField)
    export const minimized = (box: PlaceholderBox): BooleanField =>
        asInstanceOf(box.field("minimized").unwrap("minimized"), BooleanField)
    export const index = (box: PlaceholderBox): Int32Field => asInstanceOf(box.field("index").unwrap("index"), Int32Field)
    export const icon = (box: PlaceholderBox): StringField => asInstanceOf(box.field("icon").unwrap("icon"), StringField)
    export const host = <P extends Pointers>(box: PlaceholderBox): PointerField<P> =>
        asInstanceOf(box.field("host").unwrap("host"), PointerField)

    // the project's record of the missing plugin
    export const pluginRef = (box: PlaceholderBox): Option<PluginRefBox> => Option.wrap(box.graph.boxes()
        .find((candidate): candidate is PluginRefBox =>
            candidate instanceof PluginRefBox && candidate.boxType.getValue() === box.name))
}
