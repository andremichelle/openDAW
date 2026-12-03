import {asInstanceOf, Option} from "@opendaw/lib-std"
import {BooleanField, Int32Field, PlaceholderBox, PointerField, SchemaBox, StringField} from "@opendaw/lib-box"
import {PluginRefBox} from "@opendaw/studio-boxes"
import {Pointers} from "@opendaw/studio-enums"
import {PluginCatalogue} from "../../plugins/PluginCatalogue"

// a plugin device: built from its schema, or a placeholder while its plugin is missing
export type PluginBox = PlaceholderBox | SchemaBox

// The fields every device of a kind shares, read by name from a plugin box.
export namespace PluginFields {
    export const label = (box: PluginBox): StringField => asInstanceOf(box.field("label").unwrap("label"), StringField)
    export const enabled = (box: PluginBox): BooleanField => asInstanceOf(box.field("enabled").unwrap("enabled"), BooleanField)
    export const minimized = (box: PluginBox): BooleanField =>
        asInstanceOf(box.field("minimized").unwrap("minimized"), BooleanField)
    export const index = (box: PluginBox): Int32Field => asInstanceOf(box.field("index").unwrap("index"), Int32Field)
    export const icon = (box: PluginBox): StringField => asInstanceOf(box.field("icon").unwrap("icon"), StringField)
    export const host = <P extends Pointers>(box: PluginBox): PointerField<P> =>
        asInstanceOf(box.field("host").unwrap("host"), PointerField)

    // the plugin's manual from the catalogue, the manuals index for a plugin the catalogue does not know
    export const manual = (box: PluginBox): string =>
        PluginCatalogue.byBoxType(box.name).mapOr(manifest => manifest.manual, "manuals")

    // the project's record of the missing plugin
    export const pluginRef = (box: PluginBox): Option<PluginRefBox> => Option.wrap(box.graph.boxes()
        .find((candidate): candidate is PluginRefBox =>
            candidate instanceof PluginRefBox && candidate.boxType.getValue() === box.name))
}
