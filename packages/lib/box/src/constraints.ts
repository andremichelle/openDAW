import {float, int} from "@opendaw/lib-std"

export namespace Constraints {
    export type Int32 =
        | { min: int, max: int }
        | { length: int }
        | { values: Array<int> }
        | "non-negative"
        | "positive"
        | "index"
        | "any"

    export type Float32 =
        | { min: float, max: float, scaling: "linear" | "exponential" }
        | { min: float, mid: float, max: float, scaling: "decibel" }
        | "unipolar" | "bipolar" | "decibel" | "non-negative" | "positive" | "any"

    // the integer constraint as a discriminated union: the declared one has no discriminant to narrow by
    export type Int32Kind =
        | { readonly type: "range", readonly min: int, readonly max: int }
        | { readonly type: "length", readonly length: int }
        | { readonly type: "values", readonly values: ReadonlyArray<int> }
        | { readonly type: "open" }

    export const int32Kind = (constraint: Int32): Int32Kind => {
        if (typeof constraint === "string") {return {type: "open"}}
        if ("length" in constraint) {return {type: "length", length: constraint.length}}
        if ("values" in constraint) {return {type: "values", values: constraint.values}}
        return {type: "range", min: constraint.min, max: constraint.max}
    }

    // the integer lies inside the constraint (a check for untrusted values, `clampInt32` changes nothing yet)
    export const allowsInt32 = (constraint: Int32, value: int): boolean => {
        if (!Number.isInteger(value) || value < -0x80000000 || value > 0x7fffffff) {return false}
        if (constraint === "non-negative" || constraint === "index") {return value >= 0}
        if (constraint === "positive") {return value > 0}
        const kind = int32Kind(constraint)
        switch (kind.type) {
            case "range":
                return kind.min <= value && value <= kind.max
            case "length":
                return value >= 0 && value < kind.length
            case "values":
                return kind.values.includes(value)
            case "open":
                return true
        }
    }

    // a float the constraint can hold: any finite number (declared ranges are not kept by every default), minus infinity in decibel
    export const holdsFloat32 = (constraint: Float32, value: float): boolean => Number.isFinite(value)
        || (value === Number.NEGATIVE_INFINITY && (constraint === "decibel" || (typeof constraint === "object" && constraint.scaling === "decibel")))

    // TODO There are many challenges to be solved. One is project-migration:
    //  Old values might be out of range now!

    export const clampInt32 = (constraint: Constraints.Int32, value: int): int => {
        // TODO
        /*if (constraint === "any") {
            return value
        } else if (constraint === "index" || constraint === "non-negative") {
            assert(value >= 0, () => `value(${value}) must be non-negative`)
        } else if (constraint === "positive") {
            assert(value > 0, () => `value(${value}) must be positive`)
        } else if (typeof constraint === "object") {
            if ("min" in constraint && "max" in constraint) {
                assert(constraint.min <= value && value <= constraint.max,
                    () => `value(${value}) must be in minmax(${constraint.min}, ${constraint.max})`)
            } else if ("values" in constraint) {
                assert(constraint.values.includes(value),
                    () => `value(${value}) must be in values(${constraint.values.join(", ")})`)
            } else if ("length" in constraint) {
                assert(value >= 0 && value < constraint.length,
                    () => `value(${value}) must be non-negative and lower then length(${constraint.length})`)
            }
        }*/
        return value
    }
    export const clampFloat32 = (constraint: Constraints.Float32, value: float): float => {
        // TODO
        /*if (constraint === "any") {
            return value
        } else if (constraint === "unipolar") {
            assert(value >= 0 && value <= 1, () => `value(${value}) must be in [0, 1]`)
        } else if (constraint === "bipolar") {
            assert(value >= -1 && value <= 1, () => `value(${value}) must be in [-1, 1]`)
        } else if (constraint === "decibel") {
            assert(value <= 0.0, () => `value(${value}) must be in [-INFINITY, 0]`)
        } else if (constraint === "non-negative") {
            assert(value >= 0, () => `value(${value}) must be non-negative`)
        } else if (constraint === "positive") {
            assert(value > 0, () => `value(${value}) must be positive`)
        } else if (typeof constraint === "object") {
            if ("min" in constraint && "max" in constraint) {
                assert(constraint.min <= value && value <= constraint.max,
                    () => `value(${value}) must be in minmax(${constraint.min}, ${constraint.max})`)
            }
        }*/
        return value
    }
}