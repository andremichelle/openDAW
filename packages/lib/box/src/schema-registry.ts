import {isDefined, Option, panic} from "@opendaw/lib-std"
import {PointerTypes} from "./pointer"
import {BoxSchema} from "./schema"

// The box schemas known at runtime (plugins), consulted when no generated class has the name. Never unregistered:
// undo, redo and late remote updates rebuild boxes of every schema seen in this session.
export namespace SchemaRegistry {
    const schemas: Map<string, BoxSchema<PointerTypes>> = new Map()

    export const register = (schema: BoxSchema<PointerTypes>): void => {
        const name = schema.class.name
        const known = schemas.get(name)
        if (known === schema) {return}
        if (isDefined(known) && JSON.stringify(known) !== JSON.stringify(schema)) {
            return panic(`Box schema '${name}' is already registered with other fields`)
        }
        schemas.set(name, schema)
    }

    export const find = (name: string): Option<BoxSchema<PointerTypes>> => Option.wrap(schemas.get(name))
}
