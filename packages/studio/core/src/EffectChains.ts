import {isInstanceOf, Option} from "@opendaw/lib-std"
import {Box, Field} from "@opendaw/lib-box"
import {FxBundlerMacroBox, FxBundlerMappingBox} from "@opendaw/studio-boxes"
import {BoxAncestors, FxBundler} from "@opendaw/studio-adapters"

export namespace EffectChains {
    // moving a box into a chain inside its own subtree would make the chain contain itself
    export const wouldCycle = (targetField: Field, boxes: ReadonlyArray<Box>): boolean =>
        boxes.some(box => BoxAncestors.isWithin(targetField.box, box))

    // a mapping stays only while its bundler still owns the target, see FxBundler.ownerOf
    export const removeStrayMappings = (boxes: ReadonlyArray<Box>): void => {
        if (boxes.length === 0) {return}
        boxes[0].graph.boxes()
            .filter((box): box is FxBundlerMappingBox => box instanceof FxBundlerMappingBox)
            .forEach(mapping => {
                const bundler: Option<Box> = mapping.macro.targetVertex.flatMap(({box: macro}) =>
                    isInstanceOf(macro, FxBundlerMacroBox) ? macro.bundler.targetVertex.map(vertex => vertex.box) : Option.None)
                const owned = mapping.target.targetVertex.mapOr(({box: target}) => FxBundler.ownerOf(target)
                    .mapOr(owner => bundler.mapOr(own => own === owner, false), false), false)
                if (!owned) {mapping.delete()}
            })
    }
}
