import {UUID} from "@opendaw/lib-std"
import {BoxGraph} from "@opendaw/lib-box"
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
}
