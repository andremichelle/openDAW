import {Func, isDefined, Maybe, Option, panic} from "@opendaw/lib-std"
import {ArrayField, Box, BoxGraph, Field, ObjectField, PrimitiveField, PrimitiveValues, SchemaBox} from "@opendaw/lib-box"
import {BoxIO, BoxVisitor, ModulationBox} from "@opendaw/studio-boxes"
import {automationValues, migrateAutomation} from "../migration/MigrateAutomation"
import {PluginBoxes} from "./PluginBoxes"

/** a plugin from a file upgrades its boxes in a sandbox: it gets a copy of a box's values, the studio writes back its answer */
export namespace PluginSandboxMigrations {
    /** a field value as a migration sees it, bytes as numbers */
    export type Value = number | boolean | string | ReadonlyArray<number>

    /** @internal */
    export type Snapshot = {
        readonly uuid: string
        readonly name: string
        readonly fields: Readonly<Record<string, Value>>
        readonly automation: Readonly<Record<string, ReadonlyArray<number>>>
        readonly modulations: Readonly<Record<string, ReadonlyArray<number>>>
    }

    /** @internal */
    export type Result = {
        readonly values: Readonly<Record<string, Value>>
        readonly automation: Readonly<Record<string, ReadonlyArray<readonly [number, number]>>>
        readonly modulations: Readonly<Record<string, ReadonlyArray<readonly [number, number]>>>
    }

    /** @internal */
    export type Runner = Func<ReadonlyArray<Snapshot>, Promise<ReadonlyArray<Result | string>>>

    const asModulation = (box: Box): Maybe<ModulationBox> =>
        box.accept<BoxVisitor<ModulationBox>>({visitModulationBox: modulation => modulation})

    const modulationsOf = (field: Field): ReadonlyArray<ModulationBox> =>
        field.pointerHub.incoming().map(pointer => asModulation(pointer.box)).filter(isDefined)

    const valueOf = (value: PrimitiveValues): Value => typeof value === "object" ? Array.from(value) : value

    const primitives = (fields: ReadonlyArray<Field>, prefix: string): ReadonlyArray<[string, PrimitiveField]> =>
        fields.flatMap((field: Field, index: number): ReadonlyArray<[string, PrimitiveField]> => {
            const path = `${prefix}${field.parent instanceof ArrayField ? String(index) : field.fieldName}`
            if (field instanceof PrimitiveField) {return [[path, field]]}
            if (field instanceof ObjectField || field instanceof ArrayField) {return primitives(field.fields(), `${path}.`)}
            return []
        })

    // the order pointers were connected in differs in a copy of the project, the values are only looked up
    const distinct = (values: ReadonlyArray<number>): ReadonlyArray<number> => Array.from(new Set(values)).toSorted((a, b) => a - b)

    /** @internal */
    export const of = (box: SchemaBox): Snapshot => {
        const fields = primitives(box.fields(), "")
        return {
            uuid: box.address.uuid.join(","), name: box.name,
            fields: Object.fromEntries(fields.map(([path, field]) => [path, valueOf(field.getValue())])),
            automation: Object.fromEntries(fields.map(([path, field]) => [path, distinct(automationValues(field))])
                .filter(([, values]) => values.length > 0)),
            modulations: Object.fromEntries(fields.map(([path, field]): [string, ReadonlyArray<number>] => [path,
                distinct(modulationsOf(field).flatMap(modulation => [modulation.depth.getValue(),
                    ...automationValues(modulation.depth).map(unit => unit * 2.0 - 1.0)]))])
                .filter(([, values]) => values.length > 0))
        }
    }

    /** @internal */
    export const keyOf = (snapshot: Snapshot): string => {
        const text = JSON.stringify(snapshot,
            (_key, value: unknown) => typeof value === "number" && !Number.isFinite(value) ? `#${value}` : value)
        const hash = Array.from(text).reduce(([high, low], char) => {
            const code = char.charCodeAt(0)
            return [Math.imul(high ^ code, 2654435761) >>> 0, Math.imul(low ^ code, 1597334677) >>> 0]
        }, [0xdeadbeef, 0x41c6ce57])
        return `${snapshot.uuid}:${(hash[0] & 0x1fffff).toString(36)}${hash[1].toString(36)}`
    }

    /** @internal */
    export const Unchanged: Result = {values: {}, automation: {}, modulations: {}}

    const isBytes = (value: Value): value is ReadonlyArray<number> =>
        Array.isArray(value) && value.every(byte => Number.isInteger(byte) && byte >= -128 && byte <= 127)

    /** a value of the field's own type, bytes as numbers */
    const typedFor = (current: PrimitiveValues, value: Value): Option<PrimitiveValues> => {
        if (typeof current === "object") {return isBytes(value) ? Option.wrap(new Int8Array(value)) : Option.None}
        return typeof current === typeof value && typeof value !== "object" ? Option.wrap(value) : Option.None
    }

    const write = (field: PrimitiveField, value: Value): void => typedFor(field.getValue(), value).match({
        none: () => panic(`${field.debugPath} cannot take ${JSON.stringify(value)}`),
        some: typed => field.isUnsaved ? field.writeDeprecated(typed) : field.setValue(typed)
    })

    const tableOf = (pairs: ReadonlyArray<readonly [number, number]>): Func<number, number> => {
        const table = new Map(pairs.filter(pair => pair.length === 2 && pair.every(Number.isFinite)))
        return value => table.get(value) ?? value
    }

    const primitiveAt = (box: SchemaBox, path: string): PrimitiveField => {
        const field = PluginBoxes.fieldAt(box, path)
        return field instanceof PrimitiveField ? field : panic(`'${path}' of ${box.name} is no plain value`)
    }

    /** @internal */
    export const apply = (graph: BoxGraph<BoxIO.TypeMap>, box: SchemaBox, {values, automation, modulations}: Result): void => {
        Object.entries(values).forEach(([path, value]) => write(primitiveAt(box, path), value))
        Object.entries(automation).forEach(([path, pairs]) => migrateAutomation(graph, primitiveAt(box, path), tableOf(pairs)))
        Object.entries(modulations).forEach(([path, pairs]) => {
            const depth = tableOf(pairs)
            modulationsOf(primitiveAt(box, path)).forEach(modulation => {
                modulation.depth.setValue(depth(modulation.depth.getValue()))
                migrateAutomation(graph, modulation.depth, unit => (depth(unit * 2.0 - 1.0) + 1.0) / 2.0)
            })
        })
    }

    /** the default export of migrate.js, called once for every box of the plugin's types in a project or preset */
    export type Migrate = (context: Context, box: Target) => void
    /** the box being migrated */
    export type Target = {
        /** the box type */
        readonly name: string
        /** the box's uuid */
        readonly uuid: string
    }
    /** a field of the box by its path, read and written by the migration */
    export type FieldHandle = {
        /** the field's path of schema names ("highPass.frequency", "steps.3") */
        readonly path: string
        /** the value the project holds, or the one the migration wrote */
        getValue(): Value
        /** writes the value, of the field's own type */
        setValue(value: Value): void
    }
    /** what a migration gets: the fields of its box and the remapping of automation and modulation */
    export type Context = {
        /** a field of the migrated box by its path, throws for another box or a path it has not */
        field(box: Target, path: string): FieldHandle
        /** maps every automation value of a parameter, unit values (0 to 1) in and out */
        remapAutomation(field: FieldHandle, map: Func<number, number>): void
        /** maps the depth of every modulation aimed at a parameter, -1 to 1 in and out */
        remapModulations(field: FieldHandle, depth: Func<number, number>): void
    }

    /** @internal */
    export const runIn = (migrate: Migrate, snapshot: Snapshot): Result => {
        const target: Target = Object.freeze({name: snapshot.name, uuid: snapshot.uuid})
        const values: Record<string, Value> = Object.assign(Object.create(null), snapshot.fields)
        const changed: Record<string, Value> = {}
        const remapped = (pairs: ReadonlyArray<readonly [number, number]>, map: Func<number, number>) =>
            pairs.map(([input, output]): readonly [number, number] => {
                const mapped = map(output)
                if (typeof mapped !== "number" || !Number.isFinite(mapped)) {throw new Error(`a map returned ${String(mapped)}`)}
                return [input, mapped]
            })
        const automation: Record<string, ReadonlyArray<readonly [number, number]>> = {}
        const modulations: Record<string, ReadonlyArray<readonly [number, number]>> = {}
        const handles: Map<string, FieldHandle> = new Map()
        const context: Context = {
            field: (box, path) => {
                if (box !== target) {throw new Error("a migration reads its own box only")}
                if (!Object.hasOwn(values, path)) {throw new Error(`${snapshot.name} has no field '${path}'`)}
                const known = handles.get(path)
                if (known !== undefined) {return known}
                const handle: FieldHandle = Object.freeze({
                    path, getValue: () => values[path],
                    setValue: (value: Value) => {
                        values[path] = value
                        changed[path] = value
                    }
                })
                handles.set(path, handle)
                return handle
            },
            remapAutomation: ({path}, map) => {
                automation[path] = remapped(automation[path] ?? (snapshot.automation[path] ?? []).map(unit => [unit, unit]), map)
            },
            remapModulations: ({path}, depth) => {
                modulations[path] = remapped(modulations[path] ?? (snapshot.modulations[path] ?? []).map(value => [value, value]), depth)
            }
        }
        migrate(context, target)
        return {values: changed, automation, modulations}
    }

    /** @internal */
    export const isResult = (value: unknown): value is Result => {
        const record = (entry: unknown): entry is Record<string, unknown> =>
            typeof entry === "object" && isDefined(entry) && !Array.isArray(entry)
        return record(value) && record(Reflect.get(value, "values")) && record(Reflect.get(value, "automation"))
            && record(Reflect.get(value, "modulations"))
    }
}
