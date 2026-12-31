import {int, isDefined, Optional, panic, Procedure, UUID} from "@opendaw/lib-std"
import {
    BooleanField,
    Box,
    BoxGraph,
    Field,
    Float32Field,
    Int32Field,
    PrimitiveField,
    PrimitiveValues,
    StringField,
    BoxSchema,
    DeviceFields,
    DeviceSchemaBox,
    EffectDeviceSchemaBox,
    InstrumentDeviceSchemaBox,
    PointerField,
    PointerTypes,
    SchemaBox,
    SchemaRegistry
} from "@opendaw/lib-box"
import {Pointers} from "@opendaw/studio-enums"
import {RootBox} from "@opendaw/studio-boxes"
import {PluginCatalogue} from "./PluginCatalogue"
import {PluginBoxes} from "./PluginBoxes"
import {PluginCreateValue} from "./PluginManifest"

export namespace PluginDevices {
    const schemaOf = (boxType: string, shape: DeviceFields.Shape): BoxSchema<PointerTypes> => {
        const name = PluginCatalogue.byBoxType(boxType).mapOr(manifest => manifest.boxType, boxType)
        const schema = SchemaRegistry.find(name).unwrap(`no schema for '${name}'`)
        return DeviceFields.shapeOf(schema) === shape ? schema : panic(`'${boxType}' is no ${shape}`)
    }

    export const createEffect = (graph: BoxGraph, boxType: string, uuid: UUID.Bytes,
                                 constructor?: Procedure<EffectDeviceSchemaBox>): EffectDeviceSchemaBox =>
        EffectDeviceSchemaBox.create(graph, uuid, schemaOf(boxType, "effect"), constructor)

    export const createInstrument = (graph: BoxGraph, boxType: string, uuid: UUID.Bytes,
                                     constructor?: Procedure<InstrumentDeviceSchemaBox>): InstrumentDeviceSchemaBox =>
        InstrumentDeviceSchemaBox.create(graph, uuid, schemaOf(boxType, "instrument"), constructor)

    // a name in `targets` without a box (a graph without a global groove) leaves its pointer unset
    export const applyCreate = (box: SchemaBox,
                                create: Readonly<Record<string, PluginCreateValue>>,
                                targets: Readonly<Record<string, Optional<Box>>>): void =>
        Object.entries(create).forEach(([path, value]) => {
            const field = PluginBoxes.fieldAt(box, path)
            const set = (next: number | boolean | string, init: boolean): void => {
                const apply = <T extends PrimitiveValues>(primitive: PrimitiveField<T, PointerTypes>, typed: T): void =>
                    init ? primitive.setInitValue(typed) : primitive.setValue(typed)
                if ((field instanceof Int32Field || field instanceof Float32Field) && typeof next === "number") {return apply(field, next)}
                // JSON writes no infinity, a silent decibel value is the string "-Infinity"
                if (field instanceof Float32Field && next === "-Infinity") {return apply(field, Number.NEGATIVE_INFINITY)}
                if (field instanceof BooleanField && typeof next === "boolean") {return apply(field, next)}
                if (field instanceof StringField && typeof next === "string") {return apply(field, next)}
                return panic(`${box.name}: '${path}' takes no ${typeof next}`)
            }
            if (typeof value !== "object") {return set(value, false)}
            switch (value.type) {
                case "init": return set(value.value, true)
                case "random": return set(value.min + Math.floor(Math.random() * (value.max - value.min)), false)
                case "refer": {
                    if (!Object.hasOwn(targets, value.target)) {return panic(`${box.name}: no project box '${value.target}' to refer '${path}' to`)}
                    if (!(field instanceof PointerField)) {return panic(`${box.name}: '${path}' is no pointer`)}
                    const target = targets[value.target]
                    if (!isDefined(target)) {return}
                    if (!isDefined(value.field)) {return field.refer(target)}
                    return field.refer(target instanceof SchemaBox ? PluginBoxes.fieldAt(target, value.field)
                        : panic(`${box.name}: '${value.target}' has no field '${value.field}'`))
                }
            }
        })

    const refersTo = (ids: ReadonlySet<string>, value: PluginCreateValue): boolean =>
        typeof value === "object" && value.type === "refer" && ids.has(value.target)

    // a pointer to one of the `createBoxes` waits until they exist
    const applyFirst = (box: SchemaBox, boxType: string, targets: Readonly<Record<string, Optional<Box>>>): void =>
        PluginCatalogue.byBoxType(boxType).ifSome(({create, createBoxes}) => {
            const own = new Set((createBoxes ?? []).map(({id}) => id).filter(isDefined))
            applyCreate(box, Object.fromEntries(Object.entries(create ?? {}).filter(([, value]) => !refersTo(own, value))), targets)
        })

    // the project boxes a plugin's plugin.json may refer a new device to, as the studio's factories name them
    export const projectTargets = (graph: BoxGraph): Readonly<Record<string, Optional<Box>>> => {
        const rootBox = graph.boxes().find((box): box is RootBox => box instanceof RootBox)
        return {groove: rootBox?.groove.targetVertex.mapOr(target => target.box, undefined)}
    }

    export const createStockEffect = (graph: BoxGraph, boxType: string, host: Field, index: int, label: string,
                                      targets: Readonly<Record<string, Optional<Box>>>): EffectDeviceSchemaBox => {
        const device = createEffect(graph, boxType, UUID.generate(), box => {
            box.label.setValue(label)
            box.index.setValue(index)
            applyFirst(box, boxType, targets)
            box.host.refer(host)
        })
        appendCreateBoxes(graph, device, targets)
        return device
    }

    export const createStockInstrument = (graph: BoxGraph, boxType: string, host: Field, label: string, icon: string,
                                          targets: Readonly<Record<string, Optional<Box>>>,
                                          procedure?: Procedure<InstrumentDeviceSchemaBox>): InstrumentDeviceSchemaBox =>
    {
        const device = createInstrument(graph, boxType, UUID.generate(), box => {
            box.label.setValue(label)
            box.icon.setValue(icon)
            applyFirst(box, boxType, targets)
            procedure?.(box)
            box.host.refer(host)
        })
        appendCreateBoxes(graph, device, targets)
        return device
    }

    export const appendCreateBoxes = (graph: BoxGraph, device: DeviceSchemaBox, targets: Readonly<Record<string, Optional<Box>>>): void =>
        PluginCatalogue.byBoxType(device.name).ifSome(({boxes, create, createBoxes}) => {
            const ownTypes = (boxes ?? []).map(({class: {name}}) => name)
            const starts = createBoxes ?? []
            const known: Record<string, Optional<Box>> = {...targets, device}
            const own = new Set(starts.map(({id}) => id).filter(isDefined))
            starts.forEach(({box, id, into, values}) => {
                const created = PluginBoxes.append(graph, ownTypes, box, PluginBoxes.fieldAt(device, into),
                    created => {if (isDefined(values)) {applyCreate(created, values, known)}})
                if (isDefined(id)) {known[id] = created}
            })
            applyCreate(device, Object.fromEntries(Object.entries(create ?? {}).filter(([, value]) => refersTo(own, value))), known)
        })

    export const isSideChain = (pointer: PointerField): pointer is PointerField<Pointers.SideChain> =>
        pointer.pointerType === Pointers.SideChain

    export const isGroove = (pointer: PointerField): pointer is PointerField<Pointers.Groove> =>
        pointer.pointerType === Pointers.Groove

    export const isAudioFile = (pointer: PointerField): pointer is PointerField<Pointers.AudioFile> =>
        pointer.pointerType === Pointers.AudioFile

    export const isSoundfontFile = (pointer: PointerField): pointer is PointerField<Pointers.SoundfontFile> =>
        pointer.pointerType === Pointers.SoundfontFile

    export const isNeuralAmpModel = (pointer: PointerField): pointer is PointerField<Pointers.NeuralAmpModel> =>
        pointer.pointerType === Pointers.NeuralAmpModel
}
