import {Option} from "@opendaw/lib-std"
import {Tutorial} from "./Tutorial"
import {CMinorStab} from "./content/CMinorStab"

export namespace Tutorials {
    export const Route = "/tutorials"

    const bySlug: ReadonlyMap<string, Tutorial> = new Map([["c-minor-stab", CMinorStab]])

    export const find = (slug: string): Option<Tutorial> => Option.wrap(bySlug.get(slug))
}
