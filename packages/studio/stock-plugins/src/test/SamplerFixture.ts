import {asInstanceOf, Func, panic, Provider, UUID} from "@opendaw/lib-std"
import {BooleanField, Box, BoxGraph, Float32Field, InstrumentDeviceSchemaBox, Int32Field, PointerField, SchemaBox, StringField} from "@opendaw/lib-box"
import {AudioFileBox, AudioUnitBox} from "@opendaw/studio-boxes"
import {PluginBoxes, PluginDevices, PluginEditorContext, ProjectSkeleton, Sample} from "@opendaw/studio-adapters"
import {SamplerBoxes} from "../../../../../crates/stock-devices/device-sampler/editor/SamplerBoxes"

// A Sampler device in an empty project with the access its helpers work on, as a test needs it
export namespace SamplerFixture {
    export type Fixture = {
        readonly boxGraph: BoxGraph
        readonly device: InstrumentDeviceSchemaBox
        readonly access: SamplerBoxes.Access
        // a new audio file box named `name`, its uuid
        readonly file: Func<string, string>
        // the audio file box a uuid names
        readonly fileBox: Func<string, AudioFileBox>
        readonly edit: <T>(procedure: Provider<T>) => T
    }

    const OwnTypes: ReadonlyArray<string> = [SamplerBoxes.ZoneBox, SamplerBoxes.GroupBox, SamplerBoxes.ModulationBox]

    // the box a pointer refers to, read from the graph
    export const target = (pointer: PluginEditorContext.Pointer): Box => asInstanceOf(pointer, PointerField).targetVertex.unwrap("target").box

    // a bare device without the starting group and modulation, the transaction stays open when `open` is set
    export const create = (options: { open?: boolean } = {}): Fixture => {
        const {boxGraph, mandatoryBoxes: {rootBox, primaryAudioBusBox}} =
            ProjectSkeleton.empty({createOutputMaximizer: false, createDefaultUser: false})
        boxGraph.beginTransaction()
        const unit = AudioUnitBox.create(boxGraph, UUID.generate(), box => {
            box.collection.refer(rootBox.audioUnits)
            box.output.refer(primaryAudioBusBox.input)
        })
        const device = PluginDevices.createInstrument(boxGraph, "SamplerDeviceBox", UUID.generate(), box => box.host.refer(unit.input))
        if (options.open !== true) {boxGraph.endTransaction()}
        const ownerOf = (owner?: PluginEditorContext.Box): SchemaBox => owner instanceof SchemaBox ? owner : device
        const fields: PluginEditorContext.Fields = {
            number: (name, owner) => {
                const field = PluginBoxes.fieldAt(ownerOf(owner), name)
                return field instanceof Int32Field || field instanceof Float32Field ? field : panic(`'${name}' is no number`)
            },
            boolean: (name, owner) => asInstanceOf(PluginBoxes.fieldAt(ownerOf(owner), name), BooleanField),
            string: (name, owner) => asInstanceOf(PluginBoxes.fieldAt(ownerOf(owner), name), StringField),
            pointer: (name, owner) => asInstanceOf(PluginBoxes.fieldAt(ownerOf(owner), name), PointerField)
        }
        const boxes: PluginEditorContext.Boxes = PluginBoxes.access(boxGraph, OwnTypes)
        // what SamplerZones.fileOf did: the project's box of the sample, created when there is none
        const useSample = (sample: Sample): string => {
            const uuid = UUID.parse(sample.uuid)
            if (boxGraph.findBox(uuid).isEmpty()) {
                AudioFileBox.create(boxGraph, uuid, box => {
                    box.fileName.setValue(sample.name)
                    box.endInSeconds.setValue(sample.duration)
                })
            }
            return UUID.toString(uuid)
        }
        const fileName = (pointer: PluginEditorContext.Pointer): string =>
            asInstanceOf(pointer, PointerField).targetVertex.mapOr(vertex => vertex.box instanceof AudioFileBox ? vertex.box.fileName.getValue() : "", "")
        const access: SamplerBoxes.Access = {device, fields, boxes, useSample, fileName}
        const file = (name: string): string =>
            UUID.toString(AudioFileBox.create(boxGraph, UUID.generate(), box => box.fileName.setValue(name)).address.uuid)
        const fileBox = (uuid: string): AudioFileBox =>
            asInstanceOf(boxGraph.findBox(UUID.parse(uuid)).unwrap("fileBox"), AudioFileBox)
        const edit = <T>(procedure: Provider<T>): T => {
            boxGraph.beginTransaction()
            const result = procedure()
            boxGraph.endTransaction()
            return result
        }
        return {boxGraph, device, access, file, fileBox, edit}
    }
}
