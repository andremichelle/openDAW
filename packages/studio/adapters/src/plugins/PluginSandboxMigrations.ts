import {Func, isDefined, Maybe, Option, panic} from "@opendaw/lib-std"
import {ArrayField, Box, BoxGraph, Field, ObjectField, PrimitiveField, PrimitiveValues, SchemaBox} from "@opendaw/lib-box"
import {BoxIO, BoxVisitor, ModulationBox} from "@opendaw/studio-boxes"
import {automationValues, migrateAutomation} from "../migration/MigrateAutomation"
import {PluginBoxes} from "./PluginBoxes"

// a plugin from a file upgrades its boxes in a sandbox: it gets a copy of a box's values, the studio writes back its answer
export namespace PluginSandboxMigrations {
    export type Value = number | boolean | string | ReadonlyArray<number>

    export type Snapshot = {
        readonly uuid: string
        readonly name: string
        readonly fields: Readonly<Record<string, Value>>
        readonly automation: Readonly<Record<string, ReadonlyArray<number>>>
        readonly modulations: Readonly<Record<string, ReadonlyArray<number>>>
    }

    export type Result = {
        readonly values: Readonly<Record<string, Value>>
        readonly automation: Readonly<Record<string, ReadonlyArray<readonly [number, number]>>>
        readonly modulations: Readonly<Record<string, ReadonlyArray<readonly [number, number]>>>
    }

    // runs the plugin's migrate.js on snapshots, a rejected answer is a failed migration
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

    export const of = (box: SchemaBox): Snapshot => {
        const fields = primitives(box.fields(), "")
        return {
            uuid: box.address.uuid.join(","), name: box.name,
            fields: Object.fromEntries(fields.map(([path, field]) => [path, valueOf(field.getValue())])),
            automation: Object.fromEntries(fields.map(([path, field]) => [path, automationValues(field)])
                .filter(([, values]) => values.length > 0)),
            modulations: Object.fromEntries(fields.map(([path, field]): [string, ReadonlyArray<number>] => [path,
                modulationsOf(field).flatMap(modulation => [modulation.depth.getValue(),
                    ...automationValues(modulation.depth).map(unit => unit * 2.0 - 1.0)])])
                .filter(([, values]) => values.length > 0))
        }
    }

    // the same box in the same state has the same key: its uuid and a 53 bit hash of its values
    export const keyOf = (snapshot: Snapshot): string => {
        const text = JSON.stringify(snapshot,
            (_key, value: unknown) => typeof value === "number" && !Number.isFinite(value) ? `#${value}` : value)
        const hash = Array.from(text).reduce(([high, low], char) => {
            const code = char.charCodeAt(0)
            return [Math.imul(high ^ code, 2654435761) >>> 0, Math.imul(low ^ code, 1597334677) >>> 0]
        }, [0xdeadbeef, 0x41c6ce57])
        return `${snapshot.uuid}:${(hash[0] & 0x1fffff).toString(36)}${hash[1].toString(36)}`
    }

    export const Unchanged: Result = {values: {}, automation: {}, modulations: {}}

    const isBytes = (value: Value): value is ReadonlyArray<number> =>
        Array.isArray(value) && value.every(byte => Number.isInteger(byte) && byte >= -128 && byte <= 127)

    // a value of the field's own type, bytes as numbers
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

    // inside a transaction: the answer of the sandbox written into the box, its automation and its modulations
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

    export type Migrate = (context: Context, box: Target) => void
    export type Target = { readonly name: string, readonly uuid: string }
    export type FieldHandle = { readonly path: string, getValue(): Value, setValue(value: Value): void }
    // what a sandboxed migrate.js gets, the counterpart of PluginMigrationContext on a copy of the values
    export type Context = {
        field(box: Target, path: string): FieldHandle
        remapAutomation(field: FieldHandle, map: Func<number, number>): void
        remapModulations(field: FieldHandle, depth: Func<number, number>): void
    }

    // runs in the sandbox as its source text, it may refer to nothing outside its own body
    export const runIn = (migrate: Migrate, snapshot: Snapshot): Result => {
        const target: Target = Object.freeze({name: snapshot.name, uuid: snapshot.uuid})
        const values: Record<string, Value> = Object.assign(Object.create(null), snapshot.fields)
        const changed: Record<string, Value> = {}
        const remapped = (pairs: ReadonlyArray<readonly [number, number]>, map: (value: number) => number) =>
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

    export const isResult = (value: unknown): value is Result => {
        const record = (entry: unknown): entry is Record<string, unknown> =>
            typeof entry === "object" && isDefined(entry) && !Array.isArray(entry)
        return record(value) && record(Reflect.get(value, "values")) && record(Reflect.get(value, "automation"))
            && record(Reflect.get(value, "modulations"))
    }
}
