import {ByteArrayInput, isDefined, isRecord, JSONValue, Option, Optional, panic, Procedure, tryCatch, UUID} from "@opendaw/lib-std"
import {Address, ArrayField, Box, BoxGraph, Field, Float32Field, PointerField, PointerHub, PrimitiveField, PrimitiveValues, SchemaBox, SchemaObjectField, SchemaRegistry} from "@opendaw/lib-box"
import {PluginBoxes} from "./PluginBoxes"
import {PluginBoxNames} from "./PluginBoxNames"
import {PluginDevices} from "./PluginDevices"
import {PluginReplacement} from "./PluginReplacement"

export type PluginPresetValue = number | boolean | string

/** the plugin's other boxes of a sound, in the form of `BoxGraph.toJSON`: a pointer to a box that is not listed points at the device */
export type PluginPresetBoxes = Readonly<Record<string, { readonly name: string, readonly fields: JSONValue }>>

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
    /** take the place of the plugin's other boxes, without them those stay */
    readonly boxes?: PluginPresetBoxes
    /** the device's own pointers to those boxes by field path, as addresses */
    readonly pointers?: Readonly<Record<string, string>>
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

    const isBoxes = (value: unknown): value is PluginPresetBoxes => isRecord(value) && Object.values(value)
        .every(entry => isRecord(entry) && typeof entry.name === "string" && isRecord(entry.fields))

    const isPointers = (value: unknown): value is Readonly<Record<string, string>> =>
        isRecord(value) && Object.values(value).every(address => typeof address === "string")

    const othersOf = (device: Box): ReadonlyArray<Box> => PluginReplacement.membersOf(device).filter(box => box !== device)

    type BoxReader = { readonly uuid: UUID.Bytes, readonly name: string, readonly read: Procedure<Box> }
    type OwnPointer = readonly [string, Address]

    // pointers among the new boxes follow, all others point at the device
    const replaceBoxes = (device: SchemaBox, entries: ReadonlyArray<BoxReader>, pointers: ReadonlyArray<OwnPointer>): void => {
        othersOf(device).forEach(box => {if (box.isAttached()) {box.delete()}})
        const ids = UUID.newSet<{ source: UUID.Bytes, id: UUID.Bytes }>(({source}) => source)
        entries.forEach(({uuid}) => ids.add({source: uuid, id: UUID.generate()}))
        PointerField.decodeWith({
            map: (_pointer, address) => address.map(target =>
                target.moveTo(ids.opt(target.uuid).mapOr(({id}) => id, device.address.uuid)))
        }, () => entries.map(({uuid, name, read}) =>
            SchemaRegistry.create(device.graph, name, ids.get(uuid).id, read).unwrap(`${name} is not registered`))).forEach(checkPointers)
        pointers.forEach(([path, address]) => {
            const pointer = PluginBoxes.fieldAt(device, path)
            if (!(pointer instanceof PointerField)) {return panic(`${device.name}: '${path}' is no pointer`)}
            const {id} = ids.opt(address.uuid).unwrap(`${device.name}: '${path}' points at no box of the preset`)
            pointer.refer(device.graph.findVertex(address.moveTo(id)).unwrap(`${device.name}: '${path}' points to nothing`))
        })
    }

    // the device's own pointers to other boxes of its plugin
    const pointersInside = (device: Box): ReadonlyArray<OwnPointer> => {
        const others = othersOf(device)
        return device.fields().flatMap(field => field instanceof PointerField ? field.targetAddress.mapOr((address): ReadonlyArray<OwnPointer> =>
            others.some(box => UUID.equals(box.address.uuid, address.uuid)) ? [[field.fieldName, address]] : [], []) : [])
    }

    const pointersOfPreset = ({pointers}: PluginPreset): ReadonlyArray<OwnPointer> =>
        Object.entries(pointers ?? {}).map(([path, address]) => [path, Address.decode(address)])

    const pointersOf = (field: Field): ReadonlyArray<PointerField> => field instanceof PointerField ? [field]
        : Array.from(field.fields()).flatMap(each => each instanceof Field ? pointersOf(each) : [])

    // the graph finds a pointer of the wrong type too late to roll back
    const checkPointers = (box: Box): void => box.fields().flatMap(pointersOf).forEach(pointer => pointer.targetAddress.ifSome(address => {
        const target = box.graph.findVertex(address).unwrap(`${box.name} points to nothing`)
        PointerHub.validate(pointer, target).ifSome(issue => panic(`${box.name}: ${issue}`))
    }))

    // a preset must not bring boxes of another plugin or a second device
    const nameIn = (device: Box, name: string): string => {
        const plain = PluginBoxNames.plainOf(name)
        if (PluginBoxNames.pluginIdOf(plain) !== PluginBoxNames.pluginIdOf(device.name) || plain === PluginBoxNames.plainOf(device.name)) {
            return panic(`'${name}' is no other box of ${device.name}`)
        }
        return PluginBoxNames.buildOf(device.name).mapOr(build => PluginBoxNames.join(plain, build), name)
    }

    // a box by its collection and its index there, whatever its id
    const placesOf = (device: Box): ReadonlyMap<Box, string> => {
        const others = new Set(othersOf(device))
        const places = new Map<Box, string>([[device, ""]])
        const visit = (owner: Box): void => owner.incomingEdges().forEach(pointer => {
            const {box} = pointer
            if (places.has(box) || !pointer.mandatory || !(box instanceof SchemaBox) || !others.has(box)) {return}
            const index = box.field("index").unwrapOrUndefined()
            const keys = pointer.targetAddress.mapOr(({fieldKeys}) => Array.from(fieldKeys).join("."), "")
            if (box.fields().find(field => field instanceof PointerField) !== pointer) {return}
            places.set(box, `${places.get(owner)}/${keys}#${index instanceof PrimitiveField ? index.getValue() : UUID.toString(box.address.uuid)}`)
            visit(box)
        })
        visit(device)
        others.forEach(box => {if (!places.has(box)) {places.set(box, UUID.toString(box.address.uuid))}})
        return places
    }

    // name, values and pointers of each of the plugin's other boxes as one text, by place
    const boxesContent = (device: Box): ReadonlyMap<string, string> => {
        const places = placesOf(device)
        const keysOf = ({fieldKeys}: Address): string => Array.from(fieldKeys).join(".")
        const textOf = (field: Field): ReadonlyArray<string> => {
            if (field.deprecated) {return []}
            const key = keysOf(field.address)
            // a default is no 32 bit float until an undo stores and reads the box
            if (field instanceof Float32Field) {return [`${key}=${Math.fround(field.getValue())}`]}
            if (field instanceof PrimitiveField) {return [`${key}=${JSON.stringify(String(field.getValue()))}`]}
            if (field instanceof PointerField) {
                return [`${key}>${field.targetVertex.mapOr(({box, address}) => `${places.get(box) ?? UUID.toString(address.uuid)}:${keysOf(address)}`, "")}`]
            }
            return Array.from(field.fields()).flatMap(each => each instanceof Field ? textOf(each) : [])
        }
        return new Map(Array.from(places).filter(([box]) => box !== device).map(([box, place]) =>
            [place, [PluginBoxNames.plainOf(box.name), ...box.fields().flatMap(textOf)].join(";")]))
    }

    // a preset's boxes never change, they are read once per version of the plugin, none when they cannot be read
    const contents: WeakMap<PluginPresetBoxes, Map<string, Option<ReadonlyMap<string, string>>>> = new WeakMap()

    const contentIn = (device: SchemaBox, boxes: PluginPresetBoxes): Option<ReadonlyMap<string, string>> => {
        const known = contents.get(boxes) ?? new Map<string, Option<ReadonlyMap<string, string>>>()
        contents.set(boxes, known)
        const existing = known.get(device.name)
        if (isDefined(existing)) {return existing}
        const result = tryCatch(() => {
            const graph = new BoxGraph(Option.None)
            graph.beginTransaction()
            const twin = SchemaBox.create(graph, UUID.generate(), device.schema)
            replaceBoxes(twin, readersOf(device, boxes), [])
            return boxesContent(twin)
        })
        if (result.status === "failure") {console.warn(`A preset of ${device.name} cannot be read`, result.error)}
        const content = result.status === "failure" ? Option.None : Option.wrap(result.value)
        known.set(device.name, content)
        return content
    }

    const readersOf = (device: Box, boxes: PluginPresetBoxes): ReadonlyArray<BoxReader> =>
        Object.entries(boxes).map(([uuid, {name, fields}]) =>
            ({uuid: UUID.parse(uuid), name: nameIn(device, name), read: (created: Box) => created.fromJSON(fields)}))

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
            const {boxes, pointers} = entry
            if (isDefined(boxes) && !isBoxes(boxes)) {return panic(`Preset '${name}': 'boxes' must hold a name and fields by address`)}
            if (isDefined(pointers) && !isPointers(pointers)) {return panic(`Preset '${name}': 'pointers' must hold addresses by field path`)}
            return {
                ...(isDefined(boxes) ? {boxes} : {}), ...(isDefined(pointers) ? {pointers} : {}),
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
    // state and its pointers (automation, side chains) stay, the plugin's other boxes and the pointers to them too when the
    // preset has none. Call it in a transaction.
    export const apply = (box: SchemaBox, file: PluginPresetFile, preset: PluginPreset): void => {
        const {name, values, boxes} = preset
        const defaults = defaultsOf(box.name, file)
        Object.keys(values).forEach(path => {if (!defaults.has(path)) {panic(`Preset '${name}': '${path}' is no value a preset sets`)}})
        defaults.forEach((initValue, path) => {
            if (isDefined(values[path])) {return}
            const field = PluginBoxes.fieldAt(box, path)
            if (field instanceof PrimitiveField) {field.setValue(initValue)}
        })
        PluginDevices.applyCreate(box, values, {})
        if (isDefined(boxes)) {replaceBoxes(box, readersOf(box, boxes), pointersOfPreset(preset))}
    }

    // the boxes of a device and its pointers to them, as a preset holds them
    export const contentOf = (device: Box): Required<Pick<PluginPreset, "boxes" | "pointers">> => ({
        boxes: Object.fromEntries(othersOf(device).map(box =>
            [UUID.toString(box.address.uuid), {name: PluginBoxNames.plainOf(box.name), fields: box.toJSON() ?? {}}])),
        pointers: Object.fromEntries(pointersInside(device).map(([path, address]) => [path, address.toString()]))
    })

    // whether everything a device has belongs to its plugin (no samples, no modulators) and `copy` takes over all of it
    export const isSelfContained = (device: Box, dependencies: ReadonlyArray<Box>): boolean => {
        const own = new Set(PluginReplacement.membersOf(device))
        const isInside = ({uuid}: Address): boolean => device.graph.findBox(uuid).mapOr(box => own.has(box), false)
        return dependencies.every(box => own.has(box))
            && device.outgoingEdges().filter(([, address]) => isInside(address)).length === pointersInside(device).length
            && othersOf(device).every(box => box.outgoingEdges().every(([, address]) => isInside(address)))
    }

    // Every value of a device box taken over by another one of the same plugin, what `apply` leaves alone stays. Call it in a transaction.
    export const copy = (from: SchemaBox, to: SchemaBox, file: PluginPresetFile = {presets: []}): void => {
        if (from.name !== to.name) {return panic(`${from.name} has no values for ${to.name}`)}
        defaultsOf(to.name, file).forEach((_, path) => {
            const [source, target] = [PluginBoxes.fieldAt(from, path), PluginBoxes.fieldAt(to, path)]
            if (source instanceof PrimitiveField && target instanceof PrimitiveField) {target.setValue(source.getValue())}
        })
        const others = othersOf(from)
        if (others.length === 0 && othersOf(to).length === 0) {return}
        const contents = others.map(box => ({uuid: box.address.uuid, name: box.name, bytes: box.toArrayBuffer()}))
        replaceBoxes(to, contents.map(({uuid, name, bytes}) => ({uuid, name, read: (created: Box) => created.read(new ByteArrayInput(bytes))})), pointersInside(from))
    }

    // what a preset of the device would hold, by field path
    export const valuesOf = (box: SchemaBox, file: PluginPresetFile = {presets: []}): ReadonlyMap<string, PrimitiveValues> =>
        new Map([...Array.from(defaultsOf(box.name, file), ([path, initValue]): [string, PrimitiveValues] => {
            const field = PluginBoxes.fieldAt(box, path)
            return [path, field instanceof PrimitiveField ? field.getValue() : initValue]
        }), ...boxesContent(box)])

    // in the order of the preset menu
    export const ordered = (file: PluginPresetFile): ReadonlyArray<PluginPreset> =>
        [...groups(file).flatMap(({presets}) => presets), ...ungrouped(file)]

    // a device keeps its numbers as 32 bit floats, a file has infinity as text
    const same = (value: PrimitiveValues, other: PrimitiveValues): boolean =>
        typeof value === "number" ? Math.fround(value) === Math.fround(Number(other)) : value === other

    const equals = (content: ReadonlyMap<string, string>, other: ReadonlyMap<string, string>): boolean =>
        content.size === other.size && Array.from(content).every(([place, text]) => other.get(place) === text)

    // The preset whose values the device has, `chosen` before others with the same values. A device no preset fits has
    // the changed `chosen`, none without one
    export const current = (box: SchemaBox, file: PluginPresetFile, chosen: Optional<PluginPreset>)
        : Option<{ readonly preset: PluginPreset, readonly changed: boolean }> => {
        const known = isDefined(chosen) && file.presets.includes(chosen) ? [chosen] : []
        const fields = Array.from(defaultsOf(box.name, file), ([path, initValue]) => {
            const field = PluginBoxes.fieldAt(box, path)
            return {path, initValue, value: field instanceof PrimitiveField ? field.getValue() : undefined}
        })
        const boxes = [...known, ...file.presets].some(preset => isDefined(preset.boxes)) ? boxesContent(box) : new Map<string, string>()
        const fits = (preset: PluginPreset): boolean => fields.every(({path, initValue, value}) =>
            same(value, preset.values[path] ?? initValue)) && (!isDefined(preset.boxes)
            || (Object.keys(preset.boxes).length === boxes.size && contentIn(box, preset.boxes).mapOr(content => equals(boxes, content), false)))
        const fitting = [...known, ...file.presets].find(fits)
        return Option.wrap(fitting ?? known.at(0)).map(preset => ({preset, changed: !isDefined(fitting)}))
    }

    // the preset after (1) or before (-1) the current one, none at the ends of the list. Without a current one the first comes next
    export const step = (box: SchemaBox, file: PluginPresetFile, chosen: Optional<PluginPreset>, direction: -1 | 1): Option<PluginPreset> => {
        const list = ordered(file)
        return Option.wrap(list[current(box, file, chosen).mapOr(({preset}) => list.indexOf(preset), -1) + direction])
    }
}
