// The file plugin.json names as `presets`, checked against the device box of schema.json: the studio sets these values as they are
export namespace PresetFile {
    type Json = Record<string, unknown>
    type Value = { readonly type: string, readonly constraints: unknown }

    const FIRST_OWN_KEY = 10
    const PRIMITIVES = ["int32", "float32", "boolean", "string"]

    const isRecord = (value: unknown): value is Json => typeof value === "object" && value !== null && !Array.isArray(value)

    const fail = (message: string): never => {throw new Error(`presets: ${message}`)}

    // the path a preset names a value by, a hyphenated field name is camel cased as in the editor
    const identifierOf = (name: unknown): string => String(name).replace(/-([a-z])/g, (_, letter: string) => letter.toUpperCase())

    // every value of the box by path, array elements by index ("steps.3.velocity")
    const valuesOf = (path: string, field: unknown): ReadonlyArray<[string, Value]> => {
        if (!isRecord(field) || field.deprecated === true) {return []}
        const {type} = field
        if (typeof type === "string" && PRIMITIVES.includes(type)) {return [[path, {type, constraints: field.constraints}]]}
        if (type === "array") {
            return Array.from({length: Number(field.length)}, (_, index) => valuesOf(`${path}.${index}`, field.element)).flat()
        }
        if (type === "object" && isRecord(field.class) && isRecord(field.class.fields)) {
            return Object.values(field.class.fields).flatMap(each =>
                isRecord(each) ? valuesOf(`${path}.${identifierOf(each.name)}`, each) : [])
        }
        return []
    }

    const rangeOf = (type: string, constraints: unknown): readonly [number, number] => {
        if (constraints === "unipolar") {return [0, 1]}
        if (constraints === "bipolar") {return [-1, 1]}
        if (constraints === "decibel") {return [-Infinity, 0]}
        if (constraints === "positive") {return [type === "int32" ? 1 : Number.MIN_VALUE, Infinity]}
        if (constraints === "non-negative" || constraints === "index") {return [0, Infinity]}
        if (isRecord(constraints)) {
            const {min, max, length} = constraints
            if (typeof min === "number" && typeof max === "number") {return [min, max]}
            if (typeof length === "number" && type === "int32") {return [0, length - 1]}
        }
        return [-Infinity, Infinity]
    }

    const checkValue = (where: string, {type, constraints}: Value, value: unknown): void => {
        if (type === "boolean" || type === "string") {
            if (typeof value !== type) {fail(`${where} must be a ${type}`)}
            return
        }
        const silent = type === "float32" && (constraints === "decibel" || isRecord(constraints) && constraints.scaling === "decibel")
        if (value === "-Infinity" && silent) {return}
        if (typeof value !== "number" || !Number.isFinite(value)) {return fail(`${where} must be a number`)}
        if (type === "int32" && !Number.isInteger(value)) {fail(`${where} must be an integer`)}
        if (isRecord(constraints) && Array.isArray(constraints.values)) {
            if (!constraints.values.includes(value)) {fail(`${where} is ${value}, allowed are ${constraints.values.join(", ")}`)}
            return
        }
        const [min, max] = rangeOf(type, constraints)
        if (value < min || value > max) {fail(`${where} is ${value}, allowed is ${min} to ${max}`)}
    }

    const checkText = (where: string, value: unknown): void => {
        if (value !== undefined && (typeof value !== "string" || value.trim().length === 0)) {fail(`${where} must be a text`)}
    }

    const checkKeys = (where: string, record: Json, known: ReadonlyArray<string>): void => Object.keys(record).forEach(key => {
        if (!known.includes(key)) {fail(`${where} has an unknown key '${key}' (known are ${known.join(", ")})`)}
    })

    // as BoxGraph.toJSON writes them: {uuid: {name, fields: {key: value}}}, a pointer is an address "uuid/key"
    const checkBoxes = (where: string, boxes: unknown, others: ReadonlyMap<string, Json>): void => {
        if (!isRecord(boxes)) {return fail(`${where}: 'boxes' must hold boxes by their id`)}
        Object.entries(boxes).forEach(([uuid, entry]) => {
            if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(uuid)) {fail(`${where}: '${uuid}' is no uuid`)}
            if (!isRecord(entry) || !isRecord(entry.fields)) {return fail(`${where}: box ${uuid} needs a name and fields`)}
            const name = String(entry.name)
            const fields = others.get(name) ?? fail(`${where}: schema.json declares no other box '${name}'`)
            const given = entry.fields
            Object.entries(given).forEach(([key, value]) => {
                const field = fields[key]
                const at = `${where}: field ${key} of ${name}`
                if (!isRecord(field)) {return fail(`${at} is not in schema.json`)}
                if (field.type === "pointer") {
                    if (typeof value !== "string" || !/^[0-9a-f-]{36}(\/\d+)*$/.test(value)) {fail(`${at} must be an address`)}
                } else if (PRIMITIVES.includes(String(field.type))) {checkValue(at, {type: String(field.type), constraints: field.constraints}, value)}
            })
            Object.entries(fields).forEach(([key, field]) => {
                if (isRecord(field) && field.type === "pointer" && field.mandatory === true && given[key] === undefined) {
                    fail(`${where}: ${name} needs its pointer '${field.name}'`)
                }
            })
        })
    }

    // the device's own pointers to the boxes of the preset
    const checkPointers = (where: string, pointers: unknown, fields: Json, boxes: unknown): void => {
        if (!isRecord(pointers)) {return fail(`${where}: 'pointers' must hold addresses by field path`)}
        Object.entries(pointers).forEach(([path, address]) => {
            if (!Object.values(fields).some(field => isRecord(field) && field.type === "pointer" && identifierOf(field.name) === path)) {
                fail(`${where}: '${path}' is no pointer of the device`)
            }
            if (typeof address !== "string" || !/^[0-9a-f-]{36}(\/\d+)*$/.test(address) || !isRecord(boxes) || !Object.hasOwn(boxes, address.split("/")[0])) {
                fail(`${where}: '${path}' must be the address of a box of the preset`)
            }
        })
    }

    // returns the file as it is, throws with the first mistake
    export const check = (file: unknown, schema: ReadonlyArray<unknown>, boxType: string): Json => {
        const box = schema.find(entry => isRecord(entry) && isRecord(entry.class) && entry.class.name === boxType)
        const fields = isRecord(box) && isRecord(box.class) && isRecord(box.class.fields) ? box.class.fields
            : fail(`schema.json declares no '${boxType}'`)
        const values = new Map(Object.entries(fields).filter(([key]) => Number(key) >= FIRST_OWN_KEY)
            .flatMap(([, field]) => isRecord(field) ? valuesOf(identifierOf(field.name), field) : []))
        if (!isRecord(file)) {return fail("the file must be an object with a list 'presets'")}
        checkKeys("the file", file, ["license", "keep", "presets"])
        checkText("'license'", file.license)
        const keep: ReadonlyArray<unknown> = file.keep === undefined ? [] : Array.isArray(file.keep) ? file.keep : fail("'keep' must list field paths")
        const isBelow = (path: string, entry: unknown): boolean => path === entry || path.startsWith(`${entry}.`)
        keep.forEach(entry => {
            if (!Array.from(values.keys()).some(path => isBelow(path, entry))) {fail(`'keep' names '${entry}', which is no value of ${boxType}`)}
        })
        if (!Array.isArray(file.presets) || file.presets.length === 0) {return fail("the file must hold a list 'presets'")}
        // the plugin's other boxes by name, their fields by key
        const others = new Map(schema.flatMap((entry): ReadonlyArray<[string, Json]> => isRecord(entry) && isRecord(entry.class) && isRecord(entry.class.fields)
            && entry.class.name !== boxType ? [[String(entry.class.name), entry.class.fields]] : []))
        const names = new Set<string>()
        file.presets.forEach((preset: unknown, index: number) => {
            if (!isRecord(preset)) {return fail(`entry ${index + 1} is no preset`)}
            if (typeof preset.name !== "string" || preset.name.trim().length === 0) {return fail(`entry ${index + 1} has no name`)}
            checkText(`the group of '${preset.name}'`, preset.group)
            checkText(`the author of '${preset.name}'`, preset.author)
            const where = preset.group === undefined ? `'${preset.name}'` : `'${preset.group}/${preset.name}'`
            checkKeys(where, preset, ["name", "group", "author", "values", "boxes", "pointers"])
            if (names.has(where)) {fail(`${where} is there twice`)}
            names.add(where)
            if (!isRecord(preset.values)) {return fail(`${where} has no values`)}
            Object.entries(preset.values).forEach(([path, value]) => {
                const field = values.get(path) ?? fail(`${where} names '${path}', which is no value of ${boxType}`)
                if (keep.some(entry => isBelow(path, entry))) {fail(`${where} sets '${path}', which 'keep' names`)}
                checkValue(`${where}: '${path}'`, field, value)
            })
            if (preset.boxes !== undefined) {checkBoxes(where, preset.boxes, others)}
            if (preset.pointers !== undefined) {checkPointers(where, preset.pointers, fields, preset.boxes)}
        })
        return file
    }
}
