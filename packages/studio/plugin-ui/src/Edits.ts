import {Editing, Option} from "@opendaw/lib-std"
import type {PluginEditorContext} from "@opendaw/studio-adapters"

// the part of the studio's Editing the house controls use, an editor's context gives it as well
export type Edits = Pick<Editing, "modify" | "mark" | "revertPending">

export namespace Edits {
    export const of = ({edit, mark, revert}: Pick<PluginEditorContext, "edit" | "mark" | "revert">): Edits => ({
        modify: (modifier, markStep) => {
            edit(() => {modifier()}, markStep)
            return Option.None
        },
        mark,
        revertPending: revert
    })
}
