import {Field, FieldConstruct, FieldKey, Fields} from "./field"
import {UnreferenceableType} from "./pointer"
import {
    asDefined,
    DataInput,
    DataOutput,
    isDefined,
    isRecord,
    JSONValue,
    Maybe,
    Observer,
    Option,
    Optional,
    panic,
    safeExecute,
    Subscription
} from "@opendaw/lib-std"
import {Serializer} from "./serializer"
import {VertexVisitor} from "./vertex"
import {Propagation} from "./dispatchers"

export abstract class ObjectField<FIELDS extends Fields> extends Field<UnreferenceableType, FIELDS> {
    readonly #fields: FIELDS

    protected constructor(construct: FieldConstruct<UnreferenceableType>) {
        super(construct)

        this.#fields = this.initializeFields()
    }

    protected abstract initializeFields(): FIELDS

    accept<RETURN>(visitor: VertexVisitor<RETURN>): Maybe<RETURN> {
        return safeExecute(visitor.visitObjectField, this)
    }

    fields(): ReadonlyArray<Field> {return Object.values(this.#fields)}
    record(): Readonly<Record<string, Field>> {return this.#fields}
    getField<K extends keyof FIELDS>(key: K): FIELDS[K] {return asDefined(this.#fields[key])}
    optField<K extends keyof FIELDS>(key: K): Option<FIELDS[K]> {return Option.wrap(this.#fields[key])}

    subscribe(observer: Observer<this>): Subscription {
        // a notification queued for the end of the transaction is dropped when the subscription ended before
        const live = {value: true}
        const subscription = this.graph.subscribeVertexUpdates(Propagation.Children, this.address,
            () => this.graph.subscribeEndTransaction(() => {if (live.value) {observer(this)}}))
        return {terminate: () => {
            live.value = false
            subscription.terminate()
        }}
    }

    read(input: DataInput): void {Serializer.readFields(input, this.#fields)}
    write(output: DataOutput): void {Serializer.writeFields(output, this.#fields)}

    toJSON(): Optional<JSONValue> {
        if (this.deprecated) {return undefined}
        return Object.entries(this.#fields).reduce((result: Record<string, Optional<JSONValue>>, [key, field]) => {
            result[key] = field.toJSON()
            return result
        }, {})
    }

    fromJSON(record: JSONValue): void {
        if (this.deprecated) {return}
        if (isRecord(record)) {
            Object.entries(record).forEach(([key, value]) => {
                const field: Field = this.#fields[parseInt(key) as FieldKey]
                if (isDefined(value)) {
                    field.fromJSON(value)
                }
            })
        } else {
            return panic("Type mismatch")
        }
    }
}