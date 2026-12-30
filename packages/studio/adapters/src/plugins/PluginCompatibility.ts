import {isDefined} from "@opendaw/lib-std"

// What a new version of a plugin has to keep, so that projects made with an older one survive the update. The openDAW Community
// refuses a version that does not (a copy of this file), the studio warns about one from a file. It reads the raw plugin.json
// and schema.json and nothing else.
export namespace PluginCompatibility {
    export type Odplug = {
        readonly kind: string
        readonly boxType: string
        readonly migrates: boolean
        readonly schemas: ReadonlyArray<unknown>
    }
    export type WclapParameter = { readonly id: number, readonly name: string, readonly usable: boolean }
    export type Wclap = {
        readonly clapId: string
        readonly name: string
        readonly kind: string
        // absent when the plugin could not be asked
        readonly parameters?: ReadonlyArray<WclapParameter>
    }

    type Found = {
        // no migration can bring these over
        readonly lost: Array<string>
        // stored values mean something else, the plugin has to say what
        readonly changed: Array<string>
    }

    const get = (record: unknown, key: string): unknown => Reflect.get(Object(record), key)
    const listOf = (value: unknown): ReadonlyArray<unknown> => Array.isArray(value) ? value : []
    const nameOf = (schema: unknown): string => String(get(get(schema, "class"), "name") ?? "")
    const fieldsOf = (schema: unknown): ReadonlyMap<string, unknown> => new Map(Object.entries(Object(get(get(schema, "class"), "fields"))))
    const lengthOf = (field: unknown): number => Number(get(field, "length") ?? 0)

    // the same answer for objects whose keys stand in another order
    const textOf = (value: unknown): string => JSON.stringify(value, (_key, entry: unknown) =>
        typeof entry === "object" && isDefined(entry) && !Array.isArray(entry)
            ? Object.fromEntries(Object.entries(entry).toSorted(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)) : entry) ?? ""

    const isParameter = (field: unknown): boolean => {
        const accepts = listOf(get(get(field, "pointerRules"), "accepts"))
        return accepts.includes("Automation") || accepts.includes("Modulation") || accepts.includes("MIDIControl")
    }

    const compareRules = (older: unknown, newer: unknown, path: string, {lost}: Found): void => {
        const before = get(older, "pointerRules")
        const after = get(newer, "pointerRules")
        const accepted = listOf(get(after, "accepts"))
        if (listOf(get(before, "accepts")).some(type => !accepted.includes(type))) {lost.push(`${path} accepts less than before`)}
        if (get(after, "mandatory") === true && get(before, "mandatory") !== true) {lost.push(`${path} now has to be connected`)}
        if (get(after, "exclusive") === true && get(before, "exclusive") !== true) {lost.push(`${path} now takes a single connection`)}
    }

    // the stored value stands for the same thing: its range, its curve and the number of its choices
    const meaningOf = (field: unknown): string => {
        const parameter = get(field, "parameter")
        return textOf([get(field, "constraints"), get(parameter, "curve"), get(parameter, "range"), listOf(get(parameter, "labels")).length])
    }

    const needsConnection = (field: unknown): boolean => {
        const type = get(field, "type")
        if (type === "array") {return lengthOf(field) > 0 && needsConnection(get(field, "element"))}
        if (type === "object") {return Array.from(fieldsOf(field).values()).some(needsConnection)}
        return get(field, "mandatory") === true || get(get(field, "pointerRules"), "mandatory") === true
    }

    const compareField = (older: unknown, newer: unknown, path: string, found: Found): void => {
        const {lost, changed} = found
        const type = get(older, "type")
        if (type === "reserved") {
            if (needsConnection(newer)) {lost.push(`${path} is new and has to be connected`)}
            return
        }
        if (get(newer, "type") === "reserved") {
            if (isParameter(older)) {lost.push(`the parameter ${path} is gone`)} else {changed.push(`${path} is now reserved`)}
            return
        }
        if (get(newer, "type") !== type) {
            lost.push(`${path} was ${String(type)} and is now ${String(get(newer, "type"))}`)
            return
        }
        compareRules(older, newer, path, found)
        if (get(newer, "deprecated") === true && get(older, "deprecated") !== true) {changed.push(`${path} is now deprecated`)}
        if (type === "pointer") {
            if (get(older, "pointerType") !== get(newer, "pointerType")) {lost.push(`${path} points to something else`)}
            if (get(newer, "mandatory") === true && get(older, "mandatory") !== true) {lost.push(`${path} now has to be connected`)}
        } else if (type === "array") {
            if (lengthOf(newer) < lengthOf(older)) {lost.push(`the list ${path} is shorter`)}
            compareField(get(older, "element"), get(newer, "element"), path, found)
        } else if (type === "object") {
            compareFields(older, newer, `${path}.`, found)
        } else if (type === "string") {
            const values = get(newer, "values")
            if (isDefined(values) && (!isDefined(get(older, "values")) || listOf(get(older, "values")).some(value => !listOf(values).includes(value)))) {
                changed.push(`${path} takes fewer values`)
            }
        } else if (meaningOf(older) !== meaningOf(newer)) {
            changed.push(`the range of ${path} changed`)
        }
    }

    const compareFields = (older: unknown, newer: unknown, prefix: string, found: Found): void => {
        const before = fieldsOf(older)
        const after = fieldsOf(newer)
        before.forEach((field, key) => {
            const path = `${prefix}${String(get(field, "name") || `field ${key}`)}`
            const counterpart = after.get(key)
            if (isDefined(counterpart)) {
                compareField(field, counterpart, path, found)
            } else if (get(field, "type") !== "reserved") {
                found.lost.push(isParameter(field) ? `the parameter ${path} is gone` : `${path} is gone`)
            }
        })
        after.forEach((field, key) => {
            if (!before.has(key) && needsConnection(field)) {
                found.lost.push(`${prefix}${String(get(field, "name") || `field ${key}`)} is new and has to be connected`)
            }
        })
    }

    const compareBox = (older: unknown, newer: unknown, prefix: string, found: Found): void => {
        for (const tag of ["device-type", "content"]) {
            if (get(get(older, "tags"), tag) !== get(get(newer, "tags"), tag)) {found.lost.push(`${prefix}its “${tag}” changed`)}
        }
        for (const key of ["ephemeral", "resource"]) {
            if (get(older, key) !== get(newer, key)) {found.lost.push(`${prefix}its “${key}” changed`)}
        }
        compareRules(older, newer, `${prefix}the box`, found)
        compareFields(older, newer, prefix, found)
    }

    // what projects made with `older` lose, in words, empty when they survive
    export const odplug = (older: Odplug, newer: Odplug): ReadonlyArray<string> => {
        const found: Found = {lost: [], changed: []}
        if (older.kind !== newer.kind) {found.lost.push(`it was ${older.kind} and is now ${newer.kind}`)}
        if (older.boxType !== newer.boxType) {found.lost.push(`its device was ${older.boxType} and is now ${newer.boxType}`)}
        older.schemas.forEach(schema => {
            const name = nameOf(schema)
            const counterpart = newer.schemas.find(other => nameOf(other) === name)
            const prefix = name === older.boxType ? "" : `${name.substring(name.indexOf(":") + 1)}: `
            if (isDefined(counterpart)) {
                compareBox(schema, counterpart, prefix, found)
            } else if (name !== older.boxType) {
                found.lost.push(`the box ${name} is gone`)
            }
        })
        return newer.migrates ? found.lost : [...found.lost, ...found.changed.map(reason => `${reason}, which needs a migrate.js`)]
    }

    export const wclap = (older: ReadonlyArray<Wclap>, newer: ReadonlyArray<Wclap>): ReadonlyArray<string> => older.flatMap(plugin => {
        const counterpart = newer.find(({clapId}) => clapId === plugin.clapId)
        if (!isDefined(counterpart)) {return [`the plugin ${plugin.name} is gone`]}
        const prefix = older.length > 1 ? `${plugin.name}: ` : ""
        const kind = plugin.kind === counterpart.kind ? [] : [`${prefix}it was ${plugin.kind} and is now ${counterpart.kind}`]
        if (!isDefined(plugin.parameters)) {return kind}
        if (!isDefined(counterpart.parameters)) {return [...kind, `${prefix}its parameters cannot be read any more`]}
        const usable = new Set(counterpart.parameters.filter(({usable}) => usable).map(({id}) => id))
        const known = new Set(counterpart.parameters.map(({id}) => id))
        return [...kind, ...plugin.parameters.filter(({id, usable: used}) => used && !usable.has(id)).map(({id, name}) =>
            `${prefix}the parameter ${name} is ${known.has(id) ? "hidden or read-only now" : "gone"}`)]
    })
}
