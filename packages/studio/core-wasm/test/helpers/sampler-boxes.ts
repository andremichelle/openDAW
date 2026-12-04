// The Sampler plugin's boxes for engine tests: the device, its groups, zones and modulation slots as the editor's views
import {asInstanceOf, Optional, panic, Procedure, UUID} from "@opendaw/lib-std"
import {
    BooleanField, BoxGraph, Field, Float32Field, InstrumentDeviceSchemaBox, Int32Field, PointerField, PointerTypes, PrimitiveField,
    SchemaBox, StringField
} from "@opendaw/lib-box"
import {AudioFileBox} from "@opendaw/studio-boxes"
import {PluginBoxes, PluginDevices, PluginEditorContext} from "@opendaw/studio-adapters"
import {SamplerBoxes} from "../../../../../crates/stock-devices/device-sampler/editor/SamplerBoxes"

const OwnTypes: ReadonlyArray<string> = [SamplerBoxes.ZoneBox, SamplerBoxes.GroupBox, SamplerBoxes.ModulationBox]

export namespace SamplerTestBoxes {
    export const fields = (device: SchemaBox): PluginEditorContext.Fields => ({
        number: (name: string, owner?: SchemaBox): PrimitiveField<number, PointerTypes> => {
            const field = PluginBoxes.fieldAt(owner ?? device, name)
            return field instanceof Int32Field || field instanceof Float32Field ? field : panic(`'${name}' is no number`)
        },
        boolean: (name: string, owner?: SchemaBox) => asInstanceOf(PluginBoxes.fieldAt(owner ?? device, name), BooleanField),
        string: (name: string, owner?: SchemaBox) => asInstanceOf(PluginBoxes.fieldAt(owner ?? device, name), StringField),
        pointer: (name: string, owner?: SchemaBox) => asInstanceOf(PluginBoxes.fieldAt(owner ?? device, name), PointerField)
    })

    export const access = (graph: BoxGraph, device: SchemaBox): SamplerBoxes.Access => ({
        device, fields: fields(device),
        boxes: {
            collect: PluginBoxes.collect,
            append: (name: string, field: Field, procedure?: Procedure<SchemaBox>) => PluginBoxes.append(graph, OwnTypes, name, field, procedure),
            move: PluginBoxes.move,
            remove: PluginBoxes.remove,
            targetOf: PluginBoxes.targetOf,
            refer: (pointer: PointerField, uuid: Optional<string>) => PluginBoxes.refer(graph, pointer, uuid)
        },
        useSample: sample => {
            const uuid = UUID.parse(sample.uuid)
            return UUID.toString(graph.findBox<AudioFileBox>(uuid).unwrapOrElse(() => AudioFileBox.create(graph, uuid, box => {
                box.fileName.setValue(sample.name)
                box.endInSeconds.setValue(sample.duration)
            })).address.uuid)
        },
        fileName: pointer => pointer.targetVertex.mapOr(({box}) => box instanceof AudioFileBox ? box.fileName.getValue() : "", "")
    })

    // a bare Sampler (no group, no modulation) at `host`, `setup` sets its fields
    export const device = (graph: BoxGraph, host: Field, setup: Procedure<PluginEditorContext.Fields> = () => {}): InstrumentDeviceSchemaBox =>
        PluginDevices.createInstrument(graph, "SamplerDeviceBox", UUID.generate(), box => {
            box.host.refer(host)
            setup(fields(box))
        })

    export const group = (graph: BoxGraph, sampler: SchemaBox, index: number): SamplerBoxes.Group => {
        const scope = access(graph, sampler)
        const created = SamplerBoxes.group(scope, scope.boxes.append(SamplerBoxes.GroupBox, SamplerBoxes.groupsField(scope)))
        created.index.setValue(index)
        return created
    }

    export const zone = (graph: BoxGraph, sampler: SchemaBox, owner: SamplerBoxes.Group, file: AudioFileBox): SamplerBoxes.Zone => {
        const scope = access(graph, sampler)
        const created = SamplerBoxes.zone(scope, scope.boxes.append(SamplerBoxes.ZoneBox, SamplerBoxes.zonesField(scope)))
        created.group.refer(owner.zones)
        created.file.refer(file)
        return created
    }

    export const modulation = (graph: BoxGraph, sampler: SchemaBox): SamplerBoxes.Modulation => {
        const scope = access(graph, sampler)
        return SamplerBoxes.modulation(scope, scope.boxes.append(SamplerBoxes.ModulationBox, SamplerBoxes.modulationsField(scope)))
    }
}
