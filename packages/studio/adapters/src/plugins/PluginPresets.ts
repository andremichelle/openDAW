import {isDefined, isRecord, Option, Optional, panic, UUID} from "@opendaw/lib-std"
import {ArrayField, BoxGraph, Field, PrimitiveField, PrimitiveValues, SchemaBox, SchemaObjectField, SchemaRegistry} from "@opendaw/lib-box"
import {PluginBoxes} from "./PluginBoxes"
import {PluginDevices} from "./PluginDevices"

export type PluginPresetValue = number | boolean | string

/** one sound of a plugin, a field it leaves out takes its default */
export type PluginPreset = {
    /** shown in the preset menu, once per group */
    readonly name: string
    /** the submenu it is listed in, directly in the menu without one */
    readonly group?: string
    /** who made it */
    readonly author?: string
    /** the values of the device box by field path */
    readonly values: Readonly<Record<string, PluginPresetValue>>
}

/** the file plugin.json names as `presets` */
export type PluginPresetFile = {
    /** the license of the presets as SPDX names it, when it is not the plugin's */
    readonly license?: string
    /** the field paths no preset touches, also those below them (the position of a wheel) */
    readonly keep?: ReadonlyArray<string>
    /** in the order of the menu */
    readonly presets: ReadonlyArray<PluginPreset>
}

export type PluginPresetGroup = { readonly name: string, readonly presets: ReadonlyArray<PluginPreset> }

// The presets a plugin brings along, all in one file that is read when the plugin loads
export namespace PluginPresets {
    // host, label, icon, enabled, minimized: the device's place and state, not its sound
    const FIRST_OWN_KEY = 10

    export const parse = (record: unknown): PluginPresetFile => {
        if (!isRecord(record) || !Array.isArray(record.presets)) {return panic("The preset file needs a list 'presets'")}
        const optional = (value: unknown, what: string): Optional<string> =>
            !isDefined(value) || typeof value === "string" ? value : panic(`${what} must be a string`)
        const isValue = (value: unknown): value is PluginPresetValue =>
            typeof value === "number" || typeof value === "boolean" || typeof value === "string"
        const keep: unknown = record.keep ?? []
        if (!Array.isArray(keep) || !keep.every(path => typeof path === "string")) {return panic("'keep' must list field paths")}
        const presets = record.presets.map((entry: unknown, index: number): PluginPreset => {
            if (!isRecord(entry) || typeof entry.name !== "string" || entry.name.length === 0) {return panic(`Preset ${index + 1} has no name`)}
            const {name, values} = entry
            if (!isRecord(values)) {return panic(`Preset '${name}' has no values`)}
            const pairs = Object.entries(values).map(([path, value]): [string, PluginPresetValue] =>
                isValue(value) ? [path, value] : panic(`Preset '${name}': '${path}' is no value`))
            return {
                name, group: optional(entry.group, `Preset '${name}': 'group'`), author: optional(entry.author, `Preset '${name}': 'author'`),
                values: Object.fromEntries(pairs)
            }
        })
        return {license: optional(record.license, "'license'"), keep, presets}
    }

    export const ungrouped = ({presets}: PluginPresetFile): ReadonlyArray<PluginPreset> => presets.filter(({group}) => !isDefined(group))

    // in the order the file names them first
    export const groups = ({presets}: PluginPresetFile): ReadonlyArray<PluginPresetGroup> =>
        Array.from(new Set(presets.map(({group}) => group).filter(isDefined)))
            .map(name => ({name, presets: presets.filter(({group}) => group === name)}))

    const primitives = (path: string, field: Field): ReadonlyArray<[string, PrimitiveField<PrimitiveValues>]> => {
        if (field.deprecated) {return []}
        if (field instanceof PrimitiveField) {return [[path, field]]}
        if (field instanceof SchemaObjectField) {return field.fields().flatMap(each => primitives(`${path}.${each.fieldName}`, each))}
        if (field instanceof ArrayField) {return field.fields().flatMap((each: Field, index: number) => primitives(`${path}.${index}`, each))}
        return []
    }

    // the paths a preset sets with their defaults, a box in a graph of its own holds these as the schema has them
    const defaultsOf = (boxName: string, {keep}: PluginPresetFile): ReadonlyMap<string, PrimitiveValues> => {
        const kept = (path: string): boolean => (keep ?? []).some(entry => path === entry || path.startsWith(`${entry}.`))
        const graph = new BoxGraph(Option.None)
        graph.beginTransaction()
        const box = SchemaRegistry.create(graph, boxName, UUID.generate(), () => {}).unwrap(`${boxName} is not registered`)
        return new Map(box.fields().filter(({fieldKey}) => fieldKey >= FIRST_OWN_KEY)
            .flatMap(field => primitives(field.fieldName, field)).filter(([path]) => !kept(path))
            .map(([path, {initValue}]): [string, PrimitiveValues] => [path, initValue]))
    }

    // Sets every value of the device box, what the preset leaves out to its default. Its place in the project, its name and
    // state, its pointers (automation, side chains) and the plugin's other boxes stay. Call it in a transaction.
    export const apply = (box: SchemaBox, file: PluginPresetFile, {name, values}: PluginPreset): void => {
        const defaults = defaultsOf(box.name, file)
        Object.keys(values).forEach(path => {if (!defaults.has(path)) {panic(`Preset '${name}': '${path}' is no value a preset sets`)}})
        defaults.forEach((initValue, path) => {
            if (isDefined(values[path])) {return}
            const field = PluginBoxes.fieldAt(box, path)
            if (field instanceof PrimitiveField) {field.setValue(initValue)}
        })
        PluginDevices.applyCreate(box, values, {})
    }

    // Every value of a device box taken over by another one of the same plugin, what `apply` leaves alone stays. Call it in a transaction.
    export const copy = (from: SchemaBox, to: SchemaBox, file: PluginPresetFile = {presets: []}): void => {
        if (from.name !== to.name) {return panic(`${from.name} has no values for ${to.name}`)}
        defaultsOf(to.name, file).forEach((_, path) => {
            const [source, target] = [PluginBoxes.fieldAt(from, path), PluginBoxes.fieldAt(to, path)]
            if (source instanceof PrimitiveField && target instanceof PrimitiveField) {target.setValue(source.getValue())}
        })
    }

    // what a preset of the device would hold, by field path
    export const valuesOf = (box: SchemaBox, file: PluginPresetFile = {presets: []}): ReadonlyMap<string, PrimitiveValues> =>
        new Map(Array.from(defaultsOf(box.name, file), ([path, initValue]) => {
            const field = PluginBoxes.fieldAt(box, path)
            return [path, field instanceof PrimitiveField ? field.getValue() : initValue]
        }))

    export const hasValues = (box: SchemaBox, values: ReadonlyMap<string, PrimitiveValues>): boolean =>
        Array.from(values).every(([path, value]) => {
            const field = PluginBoxes.fieldAt(box, path)
            return field instanceof PrimitiveField && same(field.getValue(), value)
        })

    // in the order of the preset menu
    export const ordered = (file: PluginPresetFile): ReadonlyArray<PluginPreset> =>
        [...groups(file).flatMap(({presets}) => presets), ...ungrouped(file)]

    // a device keeps its numbers as 32 bit floats, a file has infinity as text
    const same = (value: PrimitiveValues, other: PrimitiveValues): boolean =>
        typeof value === "number" ? Math.fround(value) === Math.fround(Number(other)) : value === other

    // The preset whose values the device has, `chosen` before others with the same values. A device no preset fits has
    // the changed `chosen`, none without one
    export const current = (box: SchemaBox, file: PluginPresetFile, chosen: Optional<PluginPreset>)
        : Option<{ readonly preset: PluginPreset, readonly changed: boolean }> => {
        const known = isDefined(chosen) && file.presets.includes(chosen) ? [chosen] : []
        const fields = Array.from(defaultsOf(box.name, file), ([path, initValue]) => {
            const field = PluginBoxes.fieldAt(box, path)
            return {path, initValue, value: field instanceof PrimitiveField ? field.getValue() : undefined}
        })
        const fits = ({values}: PluginPreset): boolean => fields.every(({path, initValue, value}) =>
            same(value, values[path] ?? initValue))
        const fitting = [...known, ...file.presets].find(fits)
        return Option.wrap(fitting ?? known.at(0)).map(preset => ({preset, changed: !isDefined(fitting)}))
    }

    // the preset after (1) or before (-1) the current one, none at the ends of the list. Without a current one the first comes next
    export const step = (box: SchemaBox, file: PluginPresetFile, chosen: Optional<PluginPreset>, direction: -1 | 1): Option<PluginPreset> => {
        const list = ordered(file)
        return Option.wrap(list[current(box, file, chosen).mapOr(({preset}) => list.indexOf(preset), -1) + direction])
    }
}
