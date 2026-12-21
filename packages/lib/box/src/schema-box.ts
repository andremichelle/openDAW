import {
    asValidIdentifier,
    isDefined,
    isValidIdentifier,
    Maybe,
    Nullable,
    Option,
    panic,
    Procedure,
    Provider,
    safeExecute,
    Strings,
    Unhandled,
    UUID
} from "@opendaw/lib-std"
import {Box} from "./box"
import {Field, FieldConstruct, FieldKey, Fields} from "./field"
import {ObjectField} from "./object"
import {PointerField, PointerTypes, UnreferenceableType} from "./pointer"
import {BooleanField, ByteArrayField, Float32Field, Int32Field, StringField} from "./primitive"
import {ArrayField} from "./array"
import {AnyField, BoxSchema, ClassSchema, Referencable} from "./schema"
import {NoPointers, PointerRules, Vertex, VertexVisitor} from "./vertex"
import {BoxGraph} from "./graph"

// A box whose fields are built at runtime from its schema, instead of a class generated from that schema.
export class SchemaBox extends Box<PointerTypes, Fields> {
    static create(graph: BoxGraph, uuid: UUID.Bytes, schema: BoxSchema<PointerTypes>,
                  constructor?: Procedure<SchemaBox>): SchemaBox {
        return graph.stageBox(SchemaFields.withClass(schema.class, () => new SchemaBox(schema, uuid, graph)), constructor)
    }

    readonly #schema: BoxSchema<PointerTypes>
    readonly #tags: Readonly<Record<string, string | number | boolean>>

    protected constructor(schema: BoxSchema<PointerTypes>, uuid: UUID.Bytes, graph: BoxGraph) {
        super({
            uuid, graph, name: schema.class.name, pointerRules: SchemaFields.rulesOf(schema),
            resource: schema.resource, ephemeral: schema.ephemeral
        })
        this.#schema = schema
        // the generated classes camel case the tag keys
        this.#tags = Object.freeze(Object.fromEntries(Object.entries(schema.tags ?? {})
            .map(([key, value]) => [Strings.hyphenToCamelCase(key), value])))
    }

    get schema(): BoxSchema<PointerTypes> {return this.#schema}
    get tags(): Readonly<Record<string, string | number | boolean>> {return this.#tags}

    accept<R>(visitor: VertexVisitor<R>): Maybe<R> {return safeExecute(visitor.visitSchemaBox, this)}

    field(name: string): Option<Field> {return SchemaFields.byName(this.fields(), name)}

    protected initializeFields(): Fields {return SchemaFields.build(this)}
}

// An object field (a struct inside a box) whose fields are built from its class schema.
export class SchemaObjectField extends ObjectField<Fields> {
    static create(construct: FieldConstruct<UnreferenceableType>, schema: ClassSchema<PointerTypes>): SchemaObjectField {
        return SchemaFields.withClass(schema, () => new SchemaObjectField(construct))
    }

    private constructor(construct: FieldConstruct<UnreferenceableType>) {super(construct)}

    field(name: string): Option<Field> {return SchemaFields.byName(this.fields(), name)}

    protected initializeFields(): Fields {return SchemaFields.build(this)}
}

export namespace SchemaFields {
    // the names a field cannot take, shared by SchemaValidation
    export const ReservedNames: ReadonlySet<string> = new Set(["constructor", "pointers", "name", "address", "__proto__", "prototype"])

    // the class under construction, as Box and ObjectField build fields before a subclass can keep its schema
    const construction: { pending: Nullable<ClassSchema<PointerTypes>> } = {pending: null}

    export const withClass = <T>(schema: ClassSchema<PointerTypes>, construct: Provider<T>): T => {
        const outer = construction.pending
        construction.pending = schema
        const result = construct()
        construction.pending = outer
        return result
    }

    export const build = (parent: Vertex): Fields => {
        const schema = construction.pending ?? panic("A schema field record is built outside of its construction")
        construction.pending = null
        const fields: Record<FieldKey, Field> = {}
        Object.entries(schema.fields).forEach(([key, field]) => {
            const fieldKey: FieldKey = Number(key)
            if (field.type === "reserved") {return}
            const fieldName = identifierOf(field.name)
            if (ReservedNames.has(fieldName)) {return panic(`${fieldName} is a reserved keyword`)}
            fields[fieldKey] = create(field, {
                parent, fieldKey, fieldName, deprecated: field.deprecated === true, pointerRules: NoPointers
            })
        })
        return fields
    }

    export const rulesOf = (referencable: Referencable<PointerTypes>): PointerRules<PointerTypes> => {
        const rules = referencable.pointerRules
        return isDefined(rules) && rules.accepts.length > 0
            ? {accepts: rules.accepts, mandatory: rules.mandatory, exclusive: rules.exclusive === true}
            : NoPointers
    }

    export const byName = (fields: ReadonlyArray<Field>, name: string): Option<Field> =>
        Option.wrap(fields.find(field => field.fieldName === name))

    // the name a field is addressed by, a hyphenated name camel cased
    export const identifierOf = (name: string): string =>
        isValidIdentifier(name) ? name : asValidIdentifier(Strings.hyphenToCamelCase(name))

    // the same field factory calls the generated classes make, `construct` carries no pointer rules yet
    const create = (field: AnyField<PointerTypes>, construct: FieldConstruct<PointerTypes>): Field => {
        switch (field.type) {
            case "field":
                return Field.hook({...construct, pointerRules: rulesOf(field)})
            case "int32":
                return Int32Field.create({...construct, pointerRules: rulesOf(field)}, field.constraints, field.unit, field.value)
            case "float32":
                return Float32Field.create({...construct, pointerRules: rulesOf(field)}, field.constraints, field.unit,
                    field.value === "-Infinity" ? Number.NEGATIVE_INFINITY : field.value)
            case "bytes":
                return ByteArrayField.create({...construct, pointerRules: rulesOf(field)}, field.value)
            case "boolean":
                return BooleanField.create({...construct, pointerRules: rulesOf(field)}, field.value)
            case "string":
                return StringField.create({...construct, pointerRules: rulesOf(field)}, field.value ?? "")
            case "pointer":
                return PointerField.create({...construct, pointerRules: NoPointers}, field.pointerType, field.mandatory)
            case "array": {
                const element = field.element
                return ArrayField.create({...construct, pointerRules: NoPointers}, elementConstruct => element.type === "reserved"
                    ? panic("An array cannot hold reserved elements")
                    : create(element, elementConstruct), field.length)
            }
            case "object":
                return SchemaObjectField.create({...construct, pointerRules: NoPointers}, field.class)
            case "reserved":
                return panic("A reserved key has no field")
            default:
                return Unhandled(field)
        }
    }
}
