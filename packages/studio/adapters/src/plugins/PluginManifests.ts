import {Func, isDefined, Optional, panic, UUID} from "@opendaw/lib-std"
import {BoxSchema, PointerTypes, SchemaValidation} from "@opendaw/lib-box"
import {PluginCreateBox, PluginCreateValue, PluginManifest, PluginShortcut} from "./PluginManifest"
import {PluginSchemas} from "./PluginSchemas"
import {PluginBoxNames} from "./PluginBoxNames"
import {PluginCompatibility} from "./PluginCompatibility"

// plugin.json with the copies of its schemas, pointer types by name
export namespace PluginManifests {
    const KINDS: ReadonlyArray<PluginManifest["kind"]> = ["instrument", "audio-effect", "midi-effect"]

    const field = (record: unknown, key: string): unknown => Reflect.get(Object(record), key)

    const text = (record: unknown, key: string, optional: boolean = false): string => {
        const value = field(record, key)
        return typeof value === "string" ? value
            : optional && !isDefined(value) ? "" : panic(`plugin.json: '${key}' must be a string`)
    }

    const strings = (value: unknown, key: string): ReadonlyArray<string> => !isDefined(value) ? []
        : Array.isArray(value) && value.every(entry => typeof entry === "string") ? value.map(String)
            : panic(`plugin.json: '${key}' must be a list of names`)

    const shortcutOf = (value: unknown): PluginShortcut => {
        const {code, description, ctrl, shift, alt}: Record<string, unknown> = Object(value)
        const flag = (key: string, flagValue: unknown): Optional<boolean> => typeof flagValue === "boolean" ? flagValue
            : isDefined(flagValue) ? panic(`plugin.json: shortcut '${key}' must be true or false`) : undefined
        return typeof code === "string" && typeof description === "string"
            ? {code, description, ctrl: flag("ctrl", ctrl), shift: flag("shift", shift), alt: flag("alt", alt)}
            : panic("plugin.json: a shortcut needs a code and a description")
    }

    const shortcutsOf = (value: unknown): Optional<Readonly<Record<string, PluginShortcut>>> => {
        if (!isDefined(value)) {return undefined}
        if (typeof value !== "object" || Array.isArray(value)) {return panic("plugin.json: 'shortcuts' must map ids to shortcuts")}
        return Object.fromEntries(Object.entries(Object(value)).map(([id, shortcut]) => [id, shortcutOf(shortcut)]))
    }

    // field paths to a value, or to a reset value, a random range or a project box by name
    const createOf = (value: unknown): Optional<Readonly<Record<string, PluginCreateValue>>> => {
        if (!isDefined(value)) {return undefined}
        if (typeof value !== "object" || Array.isArray(value)) {return panic("plugin.json: 'create' must map field paths to values")}
        const valueOf = (path: string, entry: unknown): PluginCreateValue => {
            if (typeof entry === "number" || typeof entry === "boolean" || typeof entry === "string") {return entry}
            const number = (key: string): number => {
                const found = field(entry, key)
                return typeof found === "number" ? found : panic(`plugin.json: create '${path}' needs a number '${key}'`)
            }
            const type = field(entry, "type")
            const plain = field(entry, "value")
            if (type === "init" && (typeof plain === "number" || typeof plain === "boolean" || typeof plain === "string")) {
                return {type, value: plain}
            }
            if (type === "random") {return {type, min: number("min"), max: number("max")}}
            const target = field(entry, "target")
            const at = field(entry, "field")
            if (type === "refer" && typeof target === "string" && (!isDefined(at) || typeof at === "string")) {
                return {type, target, ...(typeof at === "string" ? {field: at} : {})}
            }
            return panic(`plugin.json: create '${path}' is no value, init, random or refer`)
        }
        return Object.fromEntries(Object.entries(Object(value)).map(([path, entry]) => [path, valueOf(path, entry)]))
    }

    const createBoxesOf = (value: unknown): ReadonlyArray<PluginCreateBox> => {
        if (!isDefined(value)) {return []}
        if (!Array.isArray(value)) {return panic("plugin.json: 'createBoxes' must be a list")}
        return value.map((entry: unknown): PluginCreateBox => {
            const box = field(entry, "box")
            const into = field(entry, "into")
            const id = field(entry, "id")
            if (isDefined(id) && typeof id !== "string") {return panic("plugin.json: the id of a createBoxes entry must be a text")}
            const values = createOf(field(entry, "values"))
            return typeof box === "string" && typeof into === "string"
                ? {box, into, ...(typeof id === "string" ? {id} : {}), ...(isDefined(values) ? {values} : {})}
                : panic("plugin.json: a createBoxes entry needs a box and the field it goes into")
        })
    }

    const schemaOf = (value: unknown): BoxSchema<PointerTypes> => {
        const converted: unknown = PluginSchemas.pointerNumbers(value)
        SchemaValidation.check(converted)
        return converted
    }

    // the manifest record of an added plugin with its build in every box name
    export const withBuild = (record: object, build: UUID.String): object => {
        const versioned = (value: unknown): unknown => typeof value === "string" ? PluginBoxNames.join(PluginBoxNames.plainOf(value), build) : value
        const schemaWith = (schema: unknown): unknown => {
            const {class: declared, ...rest}: Record<string, unknown> = Object(schema)
            return {...rest, class: {...Object(declared), name: versioned(field(declared, "name"))}}
        }
        const listWith = (list: unknown, map: Func<unknown, unknown>): unknown => Array.isArray(list) ? list.map(map) : list
        const {boxType, schema, boxes, createBoxes}: Record<string, unknown> = Object(record)
        return {
            ...record, build, boxType: versioned(boxType), schema: schemaWith(schema), boxes: listWith(boxes, schemaWith),
            ...(isDefined(createBoxes) ? {createBoxes: listWith(createBoxes, entry => ({...Object(entry), box: versioned(field(entry, "box"))}))} : {})
        }
    }

    // one version of a plugin: its id, with the build for an added plugin
    export const keyOf = ({id, build}: PluginManifest): string => isDefined(build) ? `${id}:${build}` : id

    // what a newer version has to keep, by the names its author wrote
    export const settingsOf = ({kind, boxType, migrate, schema, boxes}: PluginManifest): PluginCompatibility.Odplug => ({
        kind, boxType: PluginBoxNames.plainOf(boxType), migrates: isDefined(migrate),
        schemas: [schema, ...(boxes ?? [])].filter(isDefined)
            .map(entry => PluginSchemas.pointerNames({...entry, class: {...entry.class, name: PluginBoxNames.plainOf(entry.class.name)}}))
    })

    export const parse = (record: unknown): PluginManifest => {
        const kind = KINDS.find(entry => entry === field(record, "kind"))
        if (!isDefined(kind)) {return panic("plugin.json: 'kind' must be instrument, audio-effect or midi-effect")}
        const rawSchema = field(record, "schema")
        const rawBoxes = field(record, "boxes") ?? []
        if (!Array.isArray(rawBoxes)) {return panic("plugin.json: 'boxes' must be a list of box schemas")}
        const schema = isDefined(rawSchema) ? schemaOf(rawSchema) : undefined
        const boxes = rawBoxes.map(schemaOf)
        const boxType = text(record, "boxType")
        if (isDefined(schema)) {
            if (schema.class.name !== boxType) {return panic(`plugin.json: the device schema is no '${boxType}'`)}
            PluginSchemas.checkDevice(schema, kind)
        }
        boxes.forEach(box => PluginSchemas.checkTags(box, undefined))
        const names = [boxType, ...boxes.map(({class: {name}}) => name)]
        names.forEach((name, index) => {if (names.indexOf(name) !== index) {panic(`plugin.json: '${name}' is declared twice`)}})
        const version = text(record, "version", !isDefined(schema))
        const build = text(record, "build", true)
        const license = text(record, "license", true)
        const editor = text(record, "editor", true)
        const script = text(record, "script", true)
        const migrate = text(record, "migrate", true)
        const importer = text(record, "import", true)
        const presets = text(record, "presets", true)
        const accepts = strings(field(record, "accepts"), "accepts")
            .map((entry): "soundfont" => entry === "soundfont" ? entry : panic(`plugin.json: '${entry}' is nothing a plugin accepts`))
        const editorWorkers = field(record, "editorWorkers")
        const createBoxes = createBoxesOf(field(record, "createBoxes"))
        const shortcuts = shortcutsOf(field(record, "shortcuts"))
        const create = createOf(field(record, "create"))
        return {
            id: text(record, "id"), key: text(record, "key"), ...(version === "" ? {} : {version}),
            ...(build === "" ? {} : {build: UUID.asString(build)}), kind,
            name: text(record, "name"), icon: text(record, "icon"), brief: text(record, "brief"),
            description: text(record, "description"), manual: text(record, "manual"), tags: strings(field(record, "tags"), "tags"),
            ...(license === "" ? {} : {license}), boxType, module: text(record, "module"),
            workers: strings(field(record, "workers"), "workers"),
            ...(isDefined(editorWorkers) ? {editorWorkers: strings(editorWorkers, "editorWorkers")} : {}),
            ...(editor === "" ? {} : {editor}), ...(script === "" ? {} : {script}),
            ...(migrate === "" ? {} : {migrate}), ...(presets === "" ? {} : {presets}), ...(isDefined(shortcuts) ? {shortcuts} : {}),
            ...(isDefined(create) ? {create} : {}), ...(createBoxes.length > 0 ? {createBoxes} : {}),
            ...(accepts.length > 0 ? {accepts} : {}), ...(importer === "" ? {} : {import: importer}),
            ...(isDefined(schema) ? {schema} : {}), ...(boxes.length > 0 ? {boxes} : {})
        }
    }
}
