import {int, UUID} from "@opendaw/lib-std"
import {ppqn} from "@opendaw/lib-dsp"

export type NoteFact = {
    readonly uuid: UUID.String
    readonly collection: UUID.String
    readonly place: string
    readonly pitch: int
    readonly position: ppqn
    readonly start: string
    readonly length: string
}

export type CreateFact = { readonly uuids: ReadonlyArray<UUID.String>, readonly text: string }

export type DeleteFact = {
    readonly uuids: ReadonlyArray<UUID.String>
    // without the parameters a device makes itself, outside of the history
    readonly made: ReadonlyArray<UUID.String>
    readonly text: string
}

export type ChangeFact = { readonly key: string, readonly before: string, readonly after: string, readonly text: string }

// what one undo step did
export type HistoryFacts = {
    readonly notes: ReadonlyArray<NoteFact>
    readonly creates: ReadonlyArray<CreateFact>
    readonly deletes: ReadonlyArray<DeleteFact>
    readonly changes: ReadonlyArray<ChangeFact>
}

export type HistoryStep = { readonly text: string, readonly parts: ReadonlyArray<string> }
