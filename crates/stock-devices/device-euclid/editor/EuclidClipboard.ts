import {isDefined, isRecord, Maybe, UUID} from "@opendaw/lib-std"
import {Euclid} from "./Euclid"

// Euclid's entries on the studio clipboard: a lane's rhythm and a whole pattern with its groove by uuid
export namespace EuclidClipboard {
    export const LaneType = "euclid-lane"
    export const PatternType = "euclid-pattern"

    export type Pattern = { readonly rhythms: ReadonlyArray<ReadonlyArray<number>>, readonly groove: Maybe<string> }

    // whether `value` has the shape of `template`: the same keys and array lengths, the same type at every leaf
    export const sameShape = (template: unknown, value: unknown): boolean => {
        if (!isDefined(template)) {return !isDefined(value)}
        if (typeof template === "number") {return typeof value === "number" && Number.isFinite(value)}
        if (Array.isArray(template)) {
            return Array.isArray(value) && value.length === template.length
                && template.every((entry, index) => sameShape(entry, value[index]))
        }
        if (isRecord(template)) {
            return isRecord(value) && !Array.isArray(value)
                && Object.keys(template).every(key => sameShape(template[key], value[key]))
        }
        return typeof template === typeof value
    }

    const isGroove = (value: unknown): value is Maybe<string> =>
        !isDefined(value) || (typeof value === "string" && UUID.validateString(value))

    const laneTemplate: ReadonlyArray<number> = Euclid.RhythmKeys.map(() => 0)
    const rowTemplate: ReadonlyArray<number> = [...Euclid.RhythmKeys, ...Euclid.FlagKeys].map(() => 0)

    export const isLane = (value: unknown): value is ReadonlyArray<number> => sameShape(laneTemplate, value)

    export const isPattern = (value: unknown): value is Pattern => isRecord(value)
        && isGroove(value.groove) && Array.isArray(value.rhythms)
        && value.rhythms.every((row: unknown) => sameShape(rowTemplate, row))
}
