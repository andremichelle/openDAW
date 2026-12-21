import {Option} from "@opendaw/lib-std"
import {Box} from "@opendaw/lib-box"

// The boxes a box belongs to, following its mandatory pointer: a device's host, a cell's composite, a parameter box's
// device, a macro's bundler.
export namespace BoxAncestors {
    export const parentOf = (box: Box): Option<Box> =>
        Option.wrap(box.outgoingEdges().find(([pointer]) => pointer.mandatory))
            .flatMap(([, address]) => box.graph.findBox(address.uuid))

    // strictly inside: `ancestor` is a parent, grandparent, ... of `box`
    export const isInside = (box: Box, ancestor: Box): boolean =>
        parentOf(box).mapOr(parent => parent === ancestor || isInside(parent, ancestor), false)

    // `box` is `ancestor` or inside it
    export const isWithin = (box: Box, ancestor: Box): boolean => box === ancestor || isInside(box, ancestor)
}
