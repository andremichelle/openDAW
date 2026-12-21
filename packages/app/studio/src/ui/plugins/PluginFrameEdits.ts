import {Func, int, isDefined, panic, Provider, UUID} from "@opendaw/lib-std"
import {
    Address, AddressLayout, ArrayField, Box, BoxGraph, ByteArrayField, Constraints, DeviceSchemaBox, Field, Float32Field,
    Int32Field, ObjectField, PointerField, PrimitiveField, PrimitiveType, StringField
} from "@opendaw/lib-box"
import {PluginDevices, Sample} from "@opendaw/studio-adapters"
import {AudioFileBox} from "@opendaw/studio-boxes"
import {FrameTasks} from "@opendaw/plugin-frame"

type Task = FrameTasks[number]

// The checks of an edit a plugin's frame sends: its shape, the boxes and fields it may touch and the values it may write
export namespace PluginFrameEdits {
    export const MAX_TASKS = 4096
    export const MAX_STRING = 65536
    // the characters of strings and the bytes of byte fields one edit may write
    export const MAX_PAYLOAD = 1 << 20
    const MAX_DEPTH = 16
    // the device's place in the project, only the studio changes it
    const PROTECTED = ["host", "index", "enabled", "minimized", "icon"]

    export type Scope = {
        readonly box: DeviceSchemaBox
        readonly ownTypes: ReadonlyArray<string>
        readonly members: Provider<ReadonlySet<Box>>
        readonly samples: ReadonlyArray<Sample>
        readonly offers: Func<[Address, Address], boolean>
    }

    const isUuid = (value: unknown): value is UUID.Bytes => value instanceof Uint8Array && value.length === UUID.length

    const isAddress = (value: unknown): value is AddressLayout => Array.isArray(value) && value.length === 2
        && isUuid(value[0]) && value[1] instanceof Int16Array && value[1].length <= MAX_DEPTH

    // the task has the shape its type promises
    export const isTask = (value: unknown): value is Task => {
        if (typeof value !== "object" || !isDefined(value)) {return false}
        switch (Reflect.get(value, "type")) {
            case "new":
                return typeof Reflect.get(value, "name") === "string" && isUuid(Reflect.get(value, "uuid"))
                    && Reflect.get(value, "buffer") instanceof ArrayBuffer
            case "update-primitive":
                return isAddress(Reflect.get(value, "address")) && typeof Reflect.get(value, "primitiveType") === "string"
            case "update-pointer": {
                const target: unknown = Reflect.get(value, "target")
                return isAddress(Reflect.get(value, "address")) && (!isDefined(target) || isAddress(target))
            }
            case "delete":
                return isUuid(Reflect.get(value, "uuid"))
            default:
                return false
        }
    }

    export const isMember = (members: ReadonlySet<Box>, uuid: UUID.Bytes): boolean =>
        Array.from(members).some(member => UUID.equals(member.address.uuid, uuid))

    const updatePayload = (tasks: FrameTasks): int => tasks.reduce((sum, task) =>
        sum + (task.type === "update-primitive" && typeof task.value === "string" ? task.value.length : 0), 0)

    const fieldPayload = (fields: ReadonlyArray<Field>): int => fields.reduce((sum, field) => sum
        + (field instanceof ObjectField || field instanceof ArrayField ? fieldPayload(field.fields())
            : field instanceof StringField ? field.getValue().length
                : field instanceof ByteArrayField ? field.getValue().byteLength : 0), 0)

    const protectedKeys = (box: DeviceSchemaBox): ReadonlyArray<int> =>
        PROTECTED.flatMap(name => box.field(name).mapOr(field => [field.fieldKey], []))

    // the value lies inside the field's constraints, as the studio would have stored it
    const inRange = (field: PrimitiveField, value: unknown): boolean => {
        if (field instanceof Int32Field) {return typeof value === "number" && Constraints.allowsInt32(field.constraints, value)}
        if (field instanceof Float32Field) {return typeof value === "number" && Constraints.holdsFloat32(field.constraints, value)}
        if (field instanceof StringField) {return typeof value === "string" && value.length <= MAX_STRING}
        return field.type === PrimitiveType.Boolean ? typeof value === "boolean" : false
    }

    // checks the tasks against the project before they run, the boxes they add are checked by `audit` afterwards
    export const validate = (scope: Scope, graph: BoxGraph, tasks: unknown): tasks is FrameTasks => {
        if (!Array.isArray(tasks) || tasks.length > MAX_TASKS || !tasks.every(isTask)) {return false}
        if (updatePayload(tasks) > MAX_PAYLOAD) {return false}
        const {box, ownTypes} = scope
        const members = scope.members()
        const locked = protectedKeys(box)
        const added: Array<UUID.Bytes> = []
        const known = (uuid: UUID.Bytes): boolean => isMember(members, uuid) || added.some(each => UUID.equals(each, uuid))
        const writable = ([uuid, keys]: AddressLayout): boolean =>
            known(uuid) && !(UUID.equals(uuid, box.address.uuid) && keys.length > 0 && locked.includes(keys[0]))
        return tasks.every(task => {
            switch (task.type) {
                case "new":
                    if (!ownTypes.includes(task.name) || graph.findBox(task.uuid).nonEmpty()
                        || added.some(each => UUID.equals(each, task.uuid))) {return false}
                    added.push(task.uuid)
                    return true
                case "update-primitive":
                    return writable(task.address) && graph.findVertex(Address.reconstruct(task.address)).mapOr(vertex =>
                        vertex instanceof PrimitiveField && vertex.type === task.primitiveType && inRange(vertex, task.value),
                        typeof task.value !== "object")
                case "update-pointer":
                    return writable(task.address) && (!isDefined(task.target)
                        || pointerAllowed(scope, graph, known, Address.reconstruct(task.address), Address.reconstruct(task.target)))
                case "delete":
                    return isMember(members, task.uuid) && !UUID.equals(task.uuid, box.address.uuid)
                default:
                    return false
            }
        })
    }

    // a pointer refers to one of the plugin's boxes, a project's audio file, one the edit uses, or a source the studio offers
    const pointerAllowed = (scope: Scope, graph: BoxGraph, known: Func<UUID.Bytes, boolean>,
                            address: Address, target: Address): boolean => known(target.uuid) || audioFile(scope, graph, address, target)
        || scope.offers([address, target])

    const audioFile = (scope: Scope, graph: BoxGraph, address: Address, target: Address): boolean =>
        target.fieldKeys.length === 0
        && graph.findVertex(address).mapOr(vertex => vertex instanceof PointerField && PluginDevices.isAudioFile(vertex), false)
        && graph.findBox(target.uuid).match({
            some: found => found instanceof AudioFileBox,
            none: () => scope.samples.some(sample => sample.uuid === UUID.toString(target.uuid))
        })

    // the fields of the box holding a value outside their constraints
    export const outOfRange = (box: Box): ReadonlyArray<PrimitiveField> => {
        const walk = (fields: ReadonlyArray<Field>): ReadonlyArray<PrimitiveField> => fields.flatMap(field =>
            field instanceof ObjectField || field instanceof ArrayField ? walk(field.fields())
                : field instanceof PrimitiveField && field.type !== PrimitiveType.Bytes && !inRange(field, field.getValue()) ? [field] : [])
        return walk(box.fields())
    }

    // inside the edit's transaction: every added box holds values in range and points only where it may, else it rolls back
    export const audit = (scope: Scope, graph: BoxGraph, tasks: FrameTasks): void => {
        const members = scope.members()
        const added = tasks.flatMap(task => task.type === "new" ? [task.uuid] : [])
        const known = (uuid: UUID.Bytes): boolean => isMember(members, uuid) || added.some(each => UUID.equals(each, uuid))
        const payload = added.reduce((sum, uuid) => sum + fieldPayload(graph.findBox(uuid).unwrap("added box").fields()),
            updatePayload(tasks))
        if (payload > MAX_PAYLOAD) {return panic(`The edit writes ${payload} bytes, more than ${MAX_PAYLOAD}`)}
        added.forEach(uuid => {
            const box = graph.findBox(uuid).unwrap("added box")
            outOfRange(box).forEach(field => panic(`${field.toString()} is out of range`))
            box.outgoingEdges().forEach(([pointer, target]) => {
                if (!pointerAllowed(scope, graph, known, pointer.address, target)) {
                    return panic(`${pointer.toString()} may not point to ${target.toString()}`)
                }
            })
        })
    }

    // a recorded parameter value goes to a position the transport can be at
    export const isPosition = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value) && value >= 0
}
