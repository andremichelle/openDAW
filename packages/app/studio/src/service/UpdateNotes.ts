import {isDefined, isNull, Nullable, Optional} from "@opendaw/lib-std"
import * as z from "zod"

// What the openDAW Community says about a new version of a plugin beside the older ones: its author's word, and what it
// measured. An older build without a measurement is not measured (yet)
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

    const outcomeOf = (notes: UpdateNotes, builds: ReadonlyArray<string>): Optional<Measured> => {
        const outcomes = builds.map(build => measuredOf(notes, build))
        return outcomes.find(outcome => outcome?.status === "different")
            ?? (outcomes.every(isDefined) ? outcomes.at(0) : undefined)
    }

    // for the one who decides about devices on these builds: the author's word and the measurement, each for itself
    export const describe = (notes: UpdateNotes, builds: ReadonlyArray<string>): ReadonlyArray<string> => {
        const outcome = outcomeOf(notes, builds)
        const measured = !isDefined(outcome) ? "The openDAW Community has not measured its sound."
            : outcome.status === "same" ? "The openDAW Community measured the same sound."
                : `The openDAW Community measured a different sound${outcome.reason.length > 0 ? ` (${outcome.reason})` : ""}.`
        return isNull(notes.compatible) ? [measured]
            : [`Its author says it is ${notes.compatible ? "" : "not "}backwards compatible.`, measured]
    }
}
