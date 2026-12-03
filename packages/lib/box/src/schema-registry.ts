import {isDefined, Notifier, Observer, Option, panic, Procedure, Subscription, UUID} from "@opendaw/lib-std"
import {PointerTypes} from "./pointer"
import {BoxSchema} from "./schema"
import {Box} from "./box"
import {BoxGraph} from "./graph"
import {SchemaBox} from "./schema-box"
import {Placeholder, PlaceholderBox} from "./placeholder-box"
import {DeviceFields} from "./device-fields"
import {DeviceSchemaBox} from "./device-schema-box"
import {DevicePlaceholderBox} from "./device-placeholder-box"

// The box schemas known at runtime (plugins), consulted when no generated class has the name. Never unregistered:
// undo, redo and late remote updates rebuild boxes of every schema seen in this session. A name whose plugin is
// missing gets a placeholder instead, explicitly, so an unknown name anywhere else still fails loudly.
export namespace SchemaRegistry {
    const schemas: Map<string, BoxSchema<PointerTypes>> = new Map()
    const placeholders: Map<string, Placeholder> = new Map()
    const notifier: Notifier<BoxSchema<PointerTypes>> = new Notifier()

    export const register = (schema: BoxSchema<PointerTypes>): void => {
        const name = schema.class.name
        const known = schemas.get(name)
        if (known === schema) {return}
        if (isDefined(known) && JSON.stringify(known) !== JSON.stringify(schema)) {
            return panic(`Box schema '${name}' is already registered with other fields`)
        }
        schemas.set(name, schema)
        notifier.notify(schema)
    }

    export const registerPlaceholder = (placeholder: Placeholder): void => {
        if (placeholders.has(placeholder.schema.class.name)) {return}
        placeholders.set(placeholder.schema.class.name, placeholder)
        notifier.notify(placeholder.schema)
    }

    // every schema a reader of this graph's boxes needs (a placeholder's known fields), in registration order
    export const engineSchemas = (): ReadonlyArray<BoxSchema<PointerTypes>> =>
        [...schemas.values(), ...Array.from(placeholders.values()).map(({schema}) => schema)]

    export const placeholderList = (): ReadonlyArray<Placeholder> => Array.from(placeholders.values())
    export const schemaList = (): ReadonlyArray<BoxSchema<PointerTypes>> => Array.from(schemas.values())

    // a schema or a placeholder's known fields, whenever one is registered
    export const subscribe = (observer: Observer<BoxSchema<PointerTypes>>): Subscription => notifier.subscribe(observer)

    export const find = (name: string): Option<BoxSchema<PointerTypes>> => Option.wrap(schemas.get(name))

    export const knows = (name: string): boolean => schemas.has(name) || placeholders.has(name)

    // the box of a registered schema, else the placeholder of a missing one
    export const create = (graph: BoxGraph, name: string, uuid: UUID.Bytes,
                           constructor?: Procedure<Box>): Option<Box> => {
        const schema = schemas.get(name)
        if (isDefined(schema)) {
            return Option.wrap(DeviceFields.isDevice(schema)
                ? DeviceSchemaBox.create(graph, uuid, schema, constructor)
                : SchemaBox.create(graph, uuid, schema, constructor))
        }
        const placeholder = placeholders.get(name)
        if (!isDefined(placeholder)) {return Option.None}
        return Option.wrap(DeviceFields.isDevice(placeholder.schema)
            ? DevicePlaceholderBox.create(graph, uuid, placeholder, constructor)
            : PlaceholderBox.create(graph, uuid, placeholder, constructor))
    }
}
