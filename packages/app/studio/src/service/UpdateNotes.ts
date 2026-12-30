import {isDefined, isNull, Nullable, Optional, panic} from "@opendaw/lib-std"
import * as z from "zod"

// What the openDAW Community says about a new version of a plugin beside the older ones: its author's word, and what it
// measured. An older build without a measurement is measured by the studio before it asks (DeviceUpdates)
export type UpdateNotes = {
    // null where nobody was asked
    readonly compatible: Nullable<boolean>
    readonly measured: ReadonlyArray<UpdateNotes.Measured>
}

export namespace UpdateNotes {
    export type Measured = { readonly uuid: string, readonly status: "same" | "different" | "broken", readonly reason: string }

    export const None: UpdateNotes = {compatible: null, measured: []}

    export const Fields = {
        compatible: z.boolean().nullable().default(null),
        measured: z.array(z.object({
            uuid: z.string(), status: z.enum(["same", "different", "broken"]), reason: z.string().default("")
        })).default([])
    }

    const measuredOf = ({measured}: UpdateNotes, build: string): Optional<Measured> => measured.find(({uuid}) => uuid === build)

    // projects on this build move without being asked: the author's word and the measurement agree
    export const isSameSound = (notes: UpdateNotes, build: string): boolean =>
        notes.compatible === true && measuredOf(notes, build)?.status === "same"

    // projects on this build do not open with the new version, whatever its author says
    export const isBroken = (notes: UpdateNotes, build: string): boolean => measuredOf(notes, build)?.status === "broken"

    export const isMeasured = (notes: UpdateNotes, build: string): boolean => isDefined(measuredOf(notes, build))

    // for the one who decides about devices on these builds: the author's word and the measurement, each for itself
    export const describe = (notes: UpdateNotes, builds: ReadonlyArray<string>): ReadonlyArray<string> => {
        const outcomes = builds.map(build => measuredOf(notes, build) ?? panic(`the sound beside ${build} is not measured`))
        const different = outcomes.find(({status}) => status === "different")
        const measured = !isDefined(different) ? "openDAW compared both versions: they sound the same."
            : `openDAW compared both versions: they sound different${different.reason.length > 0 ? ` (${different.reason})` : ""}.`
        return isNull(notes.compatible) ? [measured]
            : [`The author says it is ${notes.compatible ? "" : "not "}backwards compatible.`, measured]
    }
}
