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

// The device boxes of stock plugins, built from the catalogue's copies of their schemas before the plugins load. An
// effect and an instrument have different common fields, each has its own class.
export namespace PluginDevices {
    const schemaOf = (boxType: string, shape: DeviceFields.Shape): BoxSchema<PointerTypes> => {
        const schema = SchemaRegistry.find(boxType).unwrap(`no schema for '${boxType}'`)
        return DeviceFields.shapeOf(schema) === shape ? schema : panic(`'${boxType}' is no ${shape}`)
    }

    export const createEffect = (graph: BoxGraph, boxType: string, uuid: UUID.Bytes,
                                 constructor?: Procedure<EffectDeviceSchemaBox>): EffectDeviceSchemaBox =>
        EffectDeviceSchemaBox.create(graph, uuid, schemaOf(boxType, "effect"), constructor)

    export const createInstrument = (graph: BoxGraph, boxType: string, uuid: UUID.Bytes,
                                     constructor?: Procedure<InstrumentDeviceSchemaBox>): InstrumentDeviceSchemaBox =>
        InstrumentDeviceSchemaBox.create(graph, uuid, schemaOf(boxType, "instrument"), constructor)

    // what plugin.json's `create` sets on a new device while it is built, `targets` the project boxes it may refer to
    // by the host's names, a name without a box (a graph without a global groove) leaves its pointer unset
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
                    if (isDefined(target)) {field.refer(target)}
                    return
                }
            }
        })

    // the project boxes a plugin's plugin.json may refer a new device to, as the studio's factories name them
    export const projectTargets = (graph: BoxGraph): Readonly<Record<string, Optional<Box>>> => {
        const rootBox = graph.boxes().find((box): box is RootBox => box instanceof RootBox)
        return {groove: rootBox?.groove.targetVertex.mapOr(target => target.box, undefined)}
    }

    // a new device of a stock plugin with its label at `index` of `host`, started as its plugin.json says
    export const createStockEffect = (graph: BoxGraph, boxType: string, host: Field, index: int, label: string,
                                      targets: Readonly<Record<string, Optional<Box>>>): EffectDeviceSchemaBox =>
        createEffect(graph, boxType, UUID.generate(), box => {
            box.label.setValue(label)
            box.index.setValue(index)
            const create = PluginCatalogue.byBoxType(boxType).mapOr(manifest => manifest.create, undefined)
            if (isDefined(create)) {applyCreate(box, create, targets)}
            box.host.refer(host)
        })

    // a new instrument of a stock plugin with its label and icon at `host`, started as its plugin.json says, then
    // as `procedure` says (a sample the factory was given)
    export const createStockInstrument = (graph: BoxGraph, boxType: string, host: Field, label: string, icon: string,
                                          targets: Readonly<Record<string, Optional<Box>>>,
                                          procedure?: Procedure<InstrumentDeviceSchemaBox>): InstrumentDeviceSchemaBox =>
    {
        const device = createInstrument(graph, boxType, UUID.generate(), box => {
            box.label.setValue(label)
            box.icon.setValue(icon)
            const create = PluginCatalogue.byBoxType(boxType).mapOr(manifest => manifest.create, undefined)
            if (isDefined(create)) {applyCreate(box, create, targets)}
            procedure?.(box)
            box.host.refer(host)
        })
        PluginCatalogue.byBoxType(boxType).ifSome(({boxes, createBoxes}) => {
            const ownTypes = (boxes ?? []).map(({class: {name}}) => name)
            const starts = createBoxes ?? []
            starts.forEach(({box, into, values}) => PluginBoxes.append(graph, ownTypes, box, PluginBoxes.fieldAt(device, into),
                created => {if (isDefined(values)) {applyCreate(created, values, targets)}}))
        })
        return device
    }

    // a plugin's pointer to the output it listens to (a compressor's key input)
    export const isSideChain = (pointer: PointerField): pointer is PointerField<Pointers.SideChain> =>
        pointer.pointerType === Pointers.SideChain

    // a plugin's pointer to a groove of the project (a Zeitgeist's)
    export const isGroove = (pointer: PointerField): pointer is PointerField<Pointers.Groove> =>
        pointer.pointerType === Pointers.Groove

    // a plugin's pointer to an audio file (a convolver's impulse response)
    export const isAudioFile = (pointer: PointerField): pointer is PointerField<Pointers.AudioFile> =>
        pointer.pointerType === Pointers.AudioFile

    export const isSoundfontFile = (pointer: PointerField): pointer is PointerField<Pointers.SoundfontFile> =>
        pointer.pointerType === Pointers.SoundfontFile

    export const isNeuralAmpModel = (pointer: PointerField): pointer is PointerField<Pointers.NeuralAmpModel> =>
        pointer.pointerType === Pointers.NeuralAmpModel
}
