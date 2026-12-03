import {ByteArrayInput, int, isAbsent, Option, UUID} from "@opendaw/lib-std"
import {Address} from "./address"
import {FieldKey} from "./field"
import {Serializer} from "./serializer"

// The box records of a serialized graph (BoxGraph.toArrayBuffer), read without any schema: a record starts with its
// creation index, name and uuid, the fields follow. Lets a loader find the box types it needs before decoding.
export namespace GraphBytes {
    export type Entry = {
        readonly creationIndex: int
        readonly name: string
        readonly uuid: UUID.Bytes
        readonly fields: ByteArrayInput // positioned at the box's fields
        readonly fieldBytes: Int8Array // the box's fields, to read them again
    }

    export const entries = (arrayBuffer: ArrayBufferLike): Array<Entry> => {
        const input = new ByteArrayInput(arrayBuffer)
        const numBoxes = input.readInt()
        const entries: Array<Entry> = []
        for (let i = 0; i < numBoxes; i++) {
            const bytes = new Int8Array(input.readInt())
            input.readBytes(bytes)
            const fields = new ByteArrayInput(bytes.buffer)
            const creationIndex = fields.readInt()
            const name = fields.readString()
            const uuid = UUID.fromDataInput(fields)
            entries.push({creationIndex, name, uuid, fields, fieldBytes: bytes.slice(fields.position)})
        }
        return entries
    }

    export const names = (arrayBuffer: ArrayBufferLike): ReadonlySet<string> =>
        new Set(entries(arrayBuffer).map(({name}) => name))

    // the target of a box's pointer field, read from its raw bytes (a pointer writes a presence flag, then the address)
    export const pointerTarget = (entry: Entry, key: FieldKey): Option<Address> => {
        const bytes = Serializer.readEntries(new ByteArrayInput(entry.fieldBytes.slice().buffer))
            .find(([fieldKey]) => fieldKey === key)?.[1]
        if (isAbsent(bytes)) {return Option.None}
        const input = new ByteArrayInput(bytes.buffer)
        return input.readBoolean() ? Option.wrap(Address.read(input)) : Option.None
    }
}
