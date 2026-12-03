import {
    ByteArrayInput,
    Checksum,
    DataInput,
    DataOutput,
    isDefined,
    Maybe,
    Nullable,
    Option,
    panic,
    Procedure,
    safeExecute,
    Strings,
    UUID
} from "@opendaw/lib-std"
import {Box} from "./box"
import {Field, FieldConstruct, FieldKey, Fields} from "./field"
import {PointerTypes} from "./pointer"
import {PointerRules, VertexVisitor} from "./vertex"
import {BoxGraph} from "./graph"
import {Serializer} from "./serializer"
import {BoxSchema} from "./schema"
import {SchemaFields} from "./schema-box"

// What a placeholder knows of a missing box type: the fields it can read (a device's host, index, label, ...) and
// the pointer types its other fields accept, so pointers into them stay resolved.
export type Placeholder = {
    readonly schema: BoxSchema<PointerTypes>
    readonly fieldRules: PointerRules<PointerTypes>
}

// A field a placeholder cannot read: its payload is kept as is and written back unchanged.
export class RawField extends Field<PointerTypes> {
    static create(construct: FieldConstruct<PointerTypes>, payload: Int8Array): RawField {
        return new RawField(construct, payload)
    }

    readonly #payload: Int8Array

    private constructor(construct: FieldConstruct<PointerTypes>, payload: Int8Array) {
        super(construct)
        this.#payload = payload
    }

    get payload(): Readonly<Int8Array> {return this.#payload}

    write(output: DataOutput): void {output.writeBytes(this.#payload)}
}

// the record a placeholder's fields live in, handed over from initializeFields (it runs inside the Box constructor)
let constructing: Nullable<Record<number, Field>> = null

// Stands in for a box whose plugin is missing: the known fields are real, every other field is kept raw, the box
// saves back byte identical. Only the known fields count in the checksum, as the engine reads only those.
export class PlaceholderBox extends Box<PointerTypes, Fields> {
    static create(graph: BoxGraph, uuid: UUID.Bytes, placeholder: Placeholder,
                  constructor?: Procedure<PlaceholderBox>): PlaceholderBox {
        return graph.stageBox(SchemaFields.withClass(placeholder.schema.class,
            () => new PlaceholderBox(placeholder, uuid, graph)), constructor)
    }

    readonly #placeholder: Placeholder
    readonly #record: Record<number, Field>
    readonly #known: Fields
    readonly #tags: Readonly<Record<string, string | number | boolean>>

    protected constructor(placeholder: Placeholder, uuid: UUID.Bytes, graph: BoxGraph) {
        super({
            uuid, graph, name: placeholder.schema.class.name, pointerRules: SchemaFields.rulesOf(placeholder.schema),
            resource: placeholder.schema.resource, ephemeral: placeholder.schema.ephemeral
        })
        this.#placeholder = placeholder
        this.#record = constructing ?? panic("A placeholder record is missing")
        constructing = null
        this.#known = {...this.#record}
        // the kind's tags (device-type), camel cased as in the generated classes
        this.#tags = Object.freeze(Object.fromEntries(Object.entries(placeholder.schema.tags ?? {})
            .map(([key, value]) => [Strings.hyphenToCamelCase(key), value])))
    }

    get placeholder(): Placeholder {return this.#placeholder}
    get tags(): Readonly<Record<string, string | number | boolean>> {return this.#tags}

    field(name: string): Option<Field> {return SchemaFields.byName(this.fields(), name)}

    isPlaceholder(): boolean {return true}

    accept<R>(visitor: VertexVisitor<R>): Maybe<R> {return safeExecute(visitor.visitPlaceholderBox, this)}

    read(input: DataInput): void {
        Serializer.readEntries(input).forEach(([key, bytes]) => {
            const known = this.#known[key]
            if (isDefined(known)) {
                known.read(new ByteArrayInput(bytes.buffer))
            } else {
                this.setRaw(key, bytes)
            }
        })
    }

    // keeps a field it cannot read (from bytes or from a Live Room document)
    setRaw(key: FieldKey, payload: Int8Array): void {
        this.#record[key] = RawField.create({
            parent: this, fieldKey: key, fieldName: String(key), deprecated: false,
            pointerRules: this.#placeholder.fieldRules
        }, payload)
    }

    isKnown(key: FieldKey): boolean {return isDefined(this.#known[key])}

    write(output: DataOutput): void {
        Serializer.writeFields(output, output instanceof Checksum ? this.#known : this.#record)
    }

    protected initializeFields(): Fields {
        const record = SchemaFields.build(this)
        constructing = record
        return record
    }
}
