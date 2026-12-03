import {Option, UUID} from "@opendaw/lib-std"
import {Box, BoxGraph, PlaceholderBox, SchemaBox} from "@opendaw/lib-box"
import {PluginRefBox, RootBox} from "@opendaw/studio-boxes"
import {PluginResolver} from "./PluginResolver"

export namespace PluginRefs {
    // records a plugin box type in the project, once, in the transaction that creates its first box
    export const ensure = (graph: BoxGraph, root: RootBox, ref: PluginResolver.Ref): PluginRefBox =>
        root.plugins.pointerHub.incoming()
            .map(pointer => pointer.box)
            .find((box): box is PluginRefBox => box instanceof PluginRefBox && box.boxType.getValue() === ref.boxType)
        ?? PluginRefBox.create(graph, UUID.generate(), box => {
            box.root.refer(root.plugins)
            box.boxType.setValue(ref.boxType)
            box.pluginId.setValue(ref.pluginId)
            box.version.setValue(ref.version)
            box.kind.setValue(ref.kind)
        })

    // after inserting boxes from a preset or a clipboard copy (they carry no refs): records their plugin box types
    export const ensureFor = (graph: BoxGraph, boxes: ReadonlyArray<Box>): void => {
        const plugins = boxes.filter(box => box instanceof SchemaBox || box instanceof PlaceholderBox)
        if (plugins.length === 0) {return}
        const root = Option.wrap(graph.boxes().find((box): box is RootBox => box instanceof RootBox))
        root.ifSome(root => plugins.forEach(box =>
            PluginResolver.refOf(box.name).ifSome(ref => ensure(graph, root, ref))))
    }
}
