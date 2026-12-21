import {int, isInstanceOf, Option, UUID} from "@opendaw/lib-std"
import {BooleanField, Box, Field, IndexedBox} from "@opendaw/lib-box"
import {BoxAncestors} from "../../BoxAncestors"
import {AutomatableParameterFieldAdapter} from "../../AutomatableParameterFieldAdapter"
import {AudioFxBundlerBox, FxBundlerMacroBox, FxBundlerMappingBox, MidiFxBundlerBox} from "@opendaw/studio-boxes"
import {AudioFxBundlerDeviceBoxAdapter} from "./AudioFxBundlerDeviceBoxAdapter"
import {MidiFxBundlerDeviceBoxAdapter} from "./MidiFxBundlerDeviceBoxAdapter"

export type FxBundlerAdapter = AudioFxBundlerDeviceBoxAdapter | MidiFxBundlerDeviceBoxAdapter
export type FxBundlerBox = AudioFxBundlerBox | MidiFxBundlerBox

export namespace FxBundler {
    export const isBundler = (value: unknown): value is FxBundlerAdapter =>
        value instanceof AudioFxBundlerDeviceBoxAdapter || value instanceof MidiFxBundlerDeviceBoxAdapter

    export const isBundlerBox = (box: unknown): box is FxBundlerBox =>
        box instanceof AudioFxBundlerBox || box instanceof MidiFxBundlerBox

    // the nearest bundler a box sits inside, never the box itself
    export const enclosingBundlerOf = (box: Box): Option<FxBundlerBox> => BoxAncestors.parentOf(box)
        .flatMap(parent => isBundlerBox(parent) ? Option.wrap(parent) : enclosingBundlerOf(parent))

    // after the highest index, so a delete never leaves two boxes on one index
    const nextIndex = (field: Field): int => field.pointerHub.incoming()
        .reduce((next, {box}) => IndexedBox.isIndexedBox(box) ? Math.max(next, box.index.getValue() + 1) : next, 0)

    export const createMacro = (bundler: FxBundlerBox): FxBundlerMacroBox => {
        const index = nextIndex(bundler.macros)
        return FxBundlerMacroBox.create(bundler.graph, UUID.generate(), box => {
            box.bundler.refer(bundler.macros)
            box.index.setValue(index)
            box.label.setValue(`Macro ${index + 1}`)
        })
    }

    // a switch flips at the halfway point, so its range reaches a full step towards its other position
    export const map = (macro: FxBundlerMacroBox, target: Field): FxBundlerMappingBox => {
        const index = nextIndex(macro.mappings)
        return FxBundlerMappingBox.create(macro.graph, UUID.generate(), box => {
            box.macro.refer(macro.mappings)
            box.target.targetAddress = Option.wrap(target.address)
            box.index.setValue(index)
            if (isInstanceOf(target, BooleanField)) {box.max.setValue(target.getValue() ? -1.0 : 1.0)}
        })
    }

    export const mappingOf = (macro: FxBundlerMacroBox, target: Field): Option<FxBundlerMappingBox> =>
        Option.wrap(macro.mappings.pointerHub.incoming().map(({box}) => box)
            .find((box): box is FxBundlerMappingBox => isInstanceOf(box, FxBundlerMappingBox)
                && box.target.targetAddress.mapOr(address => address.equals(target.address), false)))

    // whose macros may map this box: a device's nearest bundler, for a macro the bundler around its own
    export const ownerOf = (box: Box): Option<FxBundlerBox> => isInstanceOf(box, FxBundlerMacroBox)
        ? box.bundler.targetVertex.flatMap(({box: bundler}) => enclosingBundlerOf(bundler))
        : enclosingBundlerOf(box)

    export const isMappable = (parameter: AutomatableParameterFieldAdapter): boolean => {
        const value = parameter.getValue()
        return typeof value === "number" || typeof value === "boolean"
    }

    export const isMapped = (macro: FxBundlerMacroBox, target: Field): boolean => mappingOf(macro, target).nonEmpty()
}
