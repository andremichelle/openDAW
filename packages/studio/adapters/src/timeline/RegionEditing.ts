import {ppqn} from "@opendaw/lib-dsp"
import {assert, EmptyProcedure, mod, Option, panic, Procedure} from "@opendaw/lib-std"
import {AnyRegionBoxAdapter, UnionAdapterTypes} from "../UnionAdapterTypes"

export namespace RegionEditing {
    const keepOuterFades = (left: AnyRegionBoxAdapter): Procedure<AnyRegionBoxAdapter> => {
        if (left.type !== "audio-region") {return EmptyProcedure}
        const {fading} = left
        const {in: fadeIn, out: fadeOut} = fading
        return right => {
            if (right.type !== "audio-region") {return}
            fading.inField.setValue(Math.min(fadeIn, left.duration))
            fading.outField.setValue(0)
            right.fading.inField.setValue(0)
            right.fading.outField.setValue(Math.min(fadeOut, right.duration))
        }
    }

    export const cut = <REGION extends AnyRegionBoxAdapter>(region: REGION,
                                                            cut: ppqn,
                                                            consolidate: boolean): Option<REGION> => {
        if (region.position >= cut || cut >= region.complete) {return Option.None}
        if (UnionAdapterTypes.isLoopableRegion(region)) {
            const {position, complete, loopOffset, loopDuration} = region
            const applyFades = keepOuterFades(region)
            region.duration = cut - position
            const right = region.copyTo({
                position: cut,
                duration: complete - cut,
                loopOffset: mod(loopOffset + (cut - position), loopDuration),
                consolidate
            }) as REGION
            applyFades(right)
            return Option.wrap(right)
        } else {
            return panic("Not yet implemented")
        }
    }

    export const clip = <REGION extends AnyRegionBoxAdapter>(region: REGION, begin: ppqn, end: ppqn): REGION => {
        if (UnionAdapterTypes.isLoopableRegion(region)) {
            const {position, complete, loopOffset, loopDuration} = region
            if (begin - position <= 0) {return panic(`first part duration will be zero or negative(${begin - position})`)}
            if (complete - end <= 0) {return panic(`second part duration will be zero or negative(${complete - end})`)}
            const applyFades = keepOuterFades(region)
            region.duration = begin - position
            const right = region.copyTo({
                position: end,
                duration: complete - end,
                loopOffset: mod(loopOffset + (end - position), loopDuration)
            }) as REGION
            applyFades(right)
            return right
        } else {
            return panic("Not yet implemented")
        }
    }

    export const canChangeSpeed = (region: AnyRegionBoxAdapter): boolean =>
        region.type === "note-region" || (region.type === "audio-region" && region.optWarpMarkers.nonEmpty())

    export const changeSpeed = (region: AnyRegionBoxAdapter, factor: number): boolean => {
        assert(Number.isFinite(factor) && factor > 0, `speed factor must be positive (${factor})`)
        if (!canChangeSpeed(region)) {return false}
        const scale = (value: ppqn): ppqn => Math.round(value / factor)
        const length = (value: ppqn): ppqn => Math.max(1, scale(value))
        if (region.type === "note-region") {
            region.consolidate()
            region.optCollection.ifSome(collection => collection.events.asArray().slice().forEach(({box}) => {
                box.position.setValue(scale(box.position.getValue()))
                box.duration.setValue(length(box.duration.getValue()))
            }))
            region.loopDuration = length(region.loopDuration)
            region.loopOffset = scale(region.loopOffset)
            region.duration = length(region.duration)
        } else if (region.type === "audio-region") {
            region.optWarpMarkers.ifSome(markers => markers.asArray().slice()
                .forEach(({box}) => box.position.setValue(scale(box.position.getValue()))))
            const {fading} = region
            // Fades first: the duration setter shrinks fades that no longer fit.
            fading.inField.setValue(fading.in / factor)
            fading.outField.setValue(fading.out / factor)
            region.loopDuration = region.loopDuration / factor
            region.loopOffset = region.loopOffset / factor
            region.duration = region.duration / factor
        }
        return true
    }
}