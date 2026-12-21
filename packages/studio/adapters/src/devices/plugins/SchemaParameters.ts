import {MidiKeys} from "@opendaw/lib-dsp"
import {
    clamp,
    int,
    isAbsent,
    isDefined,
    Option,
    Optional,
    StringMapping,
    Strings,
    ValueMapping,
    panic
} from "@opendaw/lib-std"
import {
    ArrayField,
    AnyField,
    BooleanField,
    Constraints,
    Field,
    FieldName,
    FieldRecord,
    Float32Field,
    Int32Field,
    ObjectField,
    ParameterReset,
    ParameterSchema,
    PointerRules,
    PrimitiveField,
    PointerTypes,
    SchemaBox
} from "@opendaw/lib-box"
import {Pointers} from "@opendaw/studio-enums"
import {ParameterAdapterSet} from "../../ParameterAdapterSet"
import {AutomatableParameterFieldAdapter} from "../../AutomatableParameterFieldAdapter"

export namespace SchemaParameters {
    type Described = AnyField<PointerTypes> & FieldName

    // a parameter as the schema describes it, before it becomes an adapter
    export type Description =
        | {
        readonly type: "number", readonly field: PrimitiveField<number, PointerTypes>, readonly valueMapping: ValueMapping<number>
        readonly stringMapping: StringMapping<number>, readonly name: string, readonly anchor: Optional<number>
        readonly reset: Optional<number>
    }
        | {
        readonly type: "boolean", readonly field: BooleanField<PointerTypes>, readonly valueMapping: ValueMapping<boolean>
        readonly stringMapping: StringMapping<boolean>, readonly name: string, readonly reset: Optional<boolean>
    }

    export const describe = (box: SchemaBox): ReadonlyArray<Description> => collect(box.record(), box.schema.class.fields, "")

    // a plugin's parameters: knobs for numbers, switches for booleans
    export type Parameters = {
        readonly knobs: ReadonlyArray<AutomatableParameterFieldAdapter<number>>
        readonly switches: ReadonlyArray<AutomatableParameterFieldAdapter<boolean>>
    }

    export const None: Parameters = {knobs: [], switches: []}

    // a plugin's parameter by its schema field name, as an editor or a script facade addresses it
    export const knob = ({knobs}: Parameters, name: string): AutomatableParameterFieldAdapter<number> =>
        onlyNamed(knobs, name, "number")

    export const toggle = ({switches}: Parameters, name: string): AutomatableParameterFieldAdapter<boolean> =>
        onlyNamed(switches, name, "boolean")

    // a name nested objects share is ambiguous, knobOf and toggleOf address those by their field
    const onlyNamed = <T extends AutomatableParameterFieldAdapter<number> | AutomatableParameterFieldAdapter<boolean>>(
        parameters: ReadonlyArray<T>, name: string, type: string): T => {
        const named = parameters.filter(({field}) => field.fieldName === name)
        if (named.length > 1) {return panic(`'${name}' names ${named.length} ${type} parameters`)}
        return Option.wrap(named[0]).unwrap(`no ${type} parameter '${name}'`)
    }

    // a plugin's parameter of a field anywhere in its box (a nested band's "highPass.frequency")
    export const knobOf = ({knobs}: Parameters, field: Field): AutomatableParameterFieldAdapter<number> =>
        Option.wrap(knobs.find(knob => knob.field === field)).unwrap(`'${field.fieldName}' is no number parameter`)

    export const toggleOf = ({switches}: Parameters, field: Field): AutomatableParameterFieldAdapter<boolean> =>
        Option.wrap(switches.find(toggle => toggle.field === field)).unwrap(`'${field.fieldName}' is no boolean parameter`)

    export const create = (set: ParameterAdapterSet, box: SchemaBox): Parameters => {
        const knobs: Array<AutomatableParameterFieldAdapter<number>> = []
        const switches: Array<AutomatableParameterFieldAdapter<boolean>> = []
        describe(box).forEach(description => {
            if (description.type === "boolean") {
                switches.push(set.createParameter(description.field, description.valueMapping, description.stringMapping, description.name,
                    undefined, description.reset))
            } else {
                knobs.push(set.createParameter(description.field, description.valueMapping, description.stringMapping,
                    description.name, description.anchor, description.reset))
            }
        })
        return {knobs, switches}
    }

    const collect = (record: Readonly<Record<string, Field>>, schemas: FieldRecord<PointerTypes>,
                     prefix: string, element?: int): ReadonlyArray<Description> =>
        Object.entries(schemas).flatMap(([key, schema]) => {
            const field = record[key]
            return isAbsent(field) ? [] : collectField(field, schema, prefix, element)
        })

    // an element of a list of values is named by the list and its number ("Steps 3")
    const collectField = (field: Field, schema: Described, prefix: string, element?: int): ReadonlyArray<Description> => {
        if (schema.type === "reserved") {return []}
        if (schema.type === "object" && field instanceof ObjectField) {
            return collect(field.record(), schema.class.fields, `${prefix}${displayName(schema.name)} `, element)
        }
        if (schema.type === "array" && schema.element.type === "object" && field instanceof ArrayField) {
            const element = schema.element
            return field.fields().flatMap((entry, index) => entry instanceof ObjectField
                ? collect(entry.record(), element.class.fields, `${prefix}${displayName(schema.name)} ${index + 1} `, index) : [])
        }
        if (schema.type === "array" && field instanceof ArrayField) {
            const element = schema.element
            return element.type === "reserved" ? [] : field.fields().flatMap((entry, index) =>
                collectField(entry, {...element, name: `${schema.name} ${index + 1}`}, prefix, index))
        }
        return descriptionOf(field, schema, prefix, element).mapOr(description => [description], [])
    }

    const displayName = (name: string): string => Strings.hyphenToCamelCase(name)
        .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
        .replace(/^./, first => first.toUpperCase())

    const automatable = (rules: Optional<PointerRules<PointerTypes>>): boolean =>
        isDefined(rules) && rules.accepts.includes(Pointers.Automation)

    // a list element's name takes its number for "#" (Tubular's "OP#")
    const nameOf = (schema: Described, parameter: Optional<ParameterSchema>, prefix: string, element?: int): string =>
        isDefined(parameter?.name) ? parameter.name.replace("#", String((element ?? 0) + 1)) : `${prefix}${displayName(schema.name)}`

    // a format or labels that cannot show the float's values are refused, not ignored
    const checkFloat = (name: string, constraints: Float32Field["constraints"], parameter: Optional<ParameterSchema>): void => {
        if (parameter?.format === "note") {return panic(`'${name}': the format 'note' is for integers`)}
        if (parameter?.format === "octaves" && (typeof constraints !== "object" || constraints.scaling !== "linear")) {
            return panic(`'${name}': 'octaves' needs linear constraints in semitones`)
        }
        if (parameter?.format === "bipolar-percent" && constraints !== "unipolar") {return panic(`'${name}': 'bipolar-percent' needs unipolar constraints`)}
        const labels = parameter?.labels
        if (isDefined(labels) && (typeof constraints !== "object" || constraints.scaling !== "linear"
            || constraints.min !== 0 || constraints.max !== labels.length - 1)) {
            return panic(`'${name}': ${labels.length} labels need linear constraints from 0 to ${labels.length - 1}`)
        }
    }

    // a list element's own reset, "-Infinity" read as the number
    const resetOf = (parameter: Optional<ParameterSchema>, element: Optional<int>): Optional<ParameterReset> => {
        const reset = parameter?.reset
        return isResetList(reset) ? reset[element ?? 0] : reset
    }

    const isResetList = (reset: Optional<ParameterReset | ReadonlyArray<ParameterReset>>): reset is ReadonlyArray<ParameterReset> =>
        Array.isArray(reset)

    const numberReset = (reset: Optional<ParameterReset>): Optional<number> =>
        reset === "-Infinity" ? Number.NEGATIVE_INFINITY : typeof reset === "number" ? reset : undefined

    const descriptionOf = (field: Field, schema: Described, prefix: string, element?: int): Option<Description> => {
        if (field.deprecated) {return Option.None}
        if ((schema.type === "boolean" || schema.type === "int32" || schema.type === "float32") && schema.parameter?.omit === true) {
            return Option.None
        }
        if (schema.type === "boolean" && field instanceof BooleanField && automatable(schema.pointerRules)) {
            const reset = resetOf(schema.parameter, element)
            const labels = schema.parameter?.labels
            if (isDefined(labels) && labels.length !== 2) {return panic(`'${schema.name}': a boolean takes 2 labels, off and on`)}
            const stringMapping = isDefined(labels) ? StringMapping.values("", [false, true], [...labels]) : StringMapping.bool
            return Option.wrap({type: "boolean", field, valueMapping: ValueMapping.bool, stringMapping,
                name: nameOf(schema, schema.parameter, prefix, element), reset: typeof reset === "boolean" ? reset : undefined})
        }
        if (schema.type === "float32" && field instanceof Float32Field && automatable(schema.pointerRules)) {
            const parameter = schema.parameter
            checkFloat(schema.name, schema.constraints, parameter)
            return floatMapping(schema.constraints, parameter).map((valueMapping): Description => ({
                type: "number", field, valueMapping, stringMapping: floatFormat(schema.constraints, schema.unit, parameter),
                name: nameOf(schema, parameter, prefix, element), anchor: parameter?.anchor,
                reset: numberReset(resetOf(parameter, element))
            }))
        }
        if (schema.type === "int32" && field instanceof Int32Field && automatable(schema.pointerRules)) {
            const parameter = schema.parameter
            if (parameter?.format === "bipolar-percent" || parameter?.format === "frequency" || parameter?.format === "octaves") {
                return panic(`'${schema.name}': the format '${parameter.format}' is for floats`)
            }
            return intMapping(schema.constraints, parameter).map((valueMapping): Description => ({
                type: "number", field, valueMapping, stringMapping: intFormat(schema.unit, parameter, valueMapping, schema.constraints),
                name: nameOf(schema, parameter, prefix, element), anchor: parameter?.anchor,
                reset: numberReset(resetOf(parameter, element))
            }))
        }
        return Option.None
    }

    const floatMapping = (constraints: Float32Field["constraints"],
                          parameter: Optional<ParameterSchema>): Option<ValueMapping<number>> => {
        if (isDefined(parameter?.labels)) {return Option.wrap(ValueMapping.values(parameter.labels.map((_, index) => index)))}
        if (constraints === "unipolar") {return Option.wrap(ValueMapping.unipolar())}
        if (constraints === "bipolar") {return Option.wrap(ValueMapping.bipolar())}
        if (constraints === "decibel") {return Option.wrap(ValueMapping.DefaultDecibel)}
        if (typeof constraints === "string") {return Option.None} // an open range has no knob
        if (constraints.scaling === "decibel") {
            return Option.wrap(ValueMapping.decibel(constraints.min, constraints.mid, constraints.max))
        }
        const {min, max} = constraints
        const curve = parameter?.curve
        if (curve?.type === "power") {return Option.wrap(ValueMapping.power(curve.exponent, min, max))}
        if (curve?.type === "center") {return Option.wrap(ValueMapping.powerByCenter(curve.center, min, max))}
        return Option.wrap(constraints.scaling === "exponential" ? ValueMapping.exponential(min, max) : ValueMapping.linear(min, max))
    }

    const floatFormat = (constraints: Float32Field["constraints"], unit: string,
                         parameter: Optional<ParameterSchema>): StringMapping<number> => {
        const fractionDigits = parameter?.fractionDigits
        if (parameter?.format === "frequency") {return Frequency}
        if (parameter?.format === "bipolar-percent") {return StringMapping.percent({bipolar: true, fractionDigits: fractionDigits ?? 0})}
        if (parameter?.format === "octaves") {return octaves(fractionDigits ?? 2)}
        if (isDefined(parameter?.labels)) {return StringMapping.indices(parameter.unit ?? unit, parameter.labels)}
        if (constraints === "unipolar" || constraints === "bipolar") {return StringMapping.percent({fractionDigits: fractionDigits ?? 0})}
        return StringMapping.numeric({unit: parameter?.unit ?? unit, fractionDigits: fractionDigits ?? 1, unitPrefix: parameter?.unitPrefix})
    }

    // semitones shown and typed in octaves
    const octaves = (fractionDigits: int): StringMapping<number> => ({
        x: (semitones: number) => ({value: (semitones / 12.0).toFixed(fractionDigits), unit: "oct"}),
        y: (text: string) => {
            const typed = parseFloat(text.replace(",", "."))
            return Number.isFinite(typed) ? {type: "explicit", value: typed * 12.0} : {type: "unknown", value: text}
        }
    })

    const NoteNames: ReadonlyArray<string> = Array.from({length: 128}, (_, note) => MidiKeys.toFullString(note))
    const Note: StringMapping<number> = {
        x: (key: number) => ({unit: "", value: NoteNames[key] ?? String(key)}),
        y: (text: string) => {
            const trimmed = text.trim()
            const key = /^\d+$/.test(trimmed) ? parseInt(trimmed, 10)
                : NoteNames.findIndex(name => name.toLowerCase() === trimmed.toLowerCase())
            return key >= 0 && key <= 127 ? {type: "explicit", value: key} : {type: "unknown", value: trimmed}
        }
    }

    const FrequencyParser = StringMapping.numeric({unit: "Hz", unitPrefix: true})
    const Frequency: StringMapping<number> = {
        y: (text: string) => FrequencyParser.y(text),
        x: (hz: number) => hz >= 999.5
            ? {value: (hz / 1000.0).toFixed(hz >= 9995.0 ? 1 : 2), unit: "kHz"}
            : {value: hz.toFixed(0), unit: "Hz"}
    }

    const intMapping = (constraints: Int32Field["constraints"], parameter: Optional<ParameterSchema>): Option<ValueMapping<number>> => {
        const kind = Constraints.int32Kind(constraints)
        switch (kind.type) {
            case "open": return Option.wrap(parameter?.range).map(({min, max}) => ValueMapping.linearInteger(min, max))
            case "length": return Option.wrap(ValueMapping.linearInteger(0, kind.length - 1))
            case "values": return Option.wrap(ValueMapping.values(kind.values))
            case "range": return Option.wrap(ValueMapping.linearInteger(kind.min, kind.max))
        }
    }

    const intFormat = (unit: string, parameter: Optional<ParameterSchema>, mapping: ValueMapping<number>,
                       constraints: Int32Field["constraints"]): StringMapping<number> => {
        if (parameter?.format === "note") {return Note}
        if (isDefined(parameter) && isDefined(parameter.labels)) {
            // labels of a value list name its values in order (a filter order of 1 to 4 poles shown as 12 to 48 dB)
            const kind = Constraints.int32Kind(constraints)
            // labels of a range name its values from the lowest (Surgeon's pattern from Off at -1)
            if (kind.type === "range" && kind.min !== 0 && kind.max - kind.min + 1 === parameter.labels.length) {
                return StringMapping.values(parameter.unit ?? unit, parameter.labels.map((_, index) => kind.min + index), [...parameter.labels])
            }
            return kind.type === "values" && kind.values.length === parameter.labels.length
                ? StringMapping.values(parameter.unit ?? unit, [...kind.values], [...parameter.labels])
                : StringMapping.indices(parameter.unit ?? unit, parameter.labels)
        }
        if (isDefined(parameter) && (isDefined(parameter.off) || isDefined(parameter.offset))) {
            return offFormat(parameter.unit ?? unit, parameter.off, parameter.offset ?? 0, mapping.y(0.0), mapping.y(1.0))
        }
        return StringMapping.numeric({unit: parameter?.unit ?? unit, fractionDigits: 0})
    }

    // a typed number clamps to the range, with an offset it does not land on an Off below the shown numbers
    const offFormat = (unit: string, off: Optional<number>, offset: number, min: number, max: number): StringMapping<number> => ({
        x: (value: number) => ({unit, value: value === off ? "Off" : String(value + offset)}),
        y: (text: string) => {
            if (isDefined(off) && text.trim().toLowerCase() === "off") {return {type: "explicit", value: off}}
            const number = parseInt(text, 10)
            const lower = off === min && offset > 0 ? min + 1 : min
            return Number.isFinite(number)
                ? {type: "explicit", value: clamp(number - offset, lower, max)}
                : {type: "unknown", value: text}
        }
    })
}
