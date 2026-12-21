import {Func, int, Optional} from "@opendaw/lib-std"

import type {PluginEditorContext, Sample} from "@opendaw/studio-adapters"

type NumberField = PluginEditorContext.Value<number>
type BooleanField = PluginEditorContext.Value<boolean>
type StringField = PluginEditorContext.Value<string>

// The Sampler's boxes as typed views of their fields, read through the host (a plugin compiles no box class)
export namespace SamplerBoxes {
    // what the Sampler's helpers work with: its device box, its fields and boxes, the samples of the project
    export type Access = {
        readonly device: PluginEditorContext.Box
        readonly fields: PluginEditorContext.Fields
        readonly boxes: PluginEditorContext.Boxes
        // inside an edit: the uuid of the project's audio file of a sample, made when there is none
        readonly useSample: Func<Sample, string>
        // the name of the audio file a pointer refers to, empty without one
        readonly fileName: Func<PluginEditorContext.Pointer, string>
    }

    export type Zone = {
        readonly box: PluginEditorContext.Box
        readonly device: PluginEditorContext.Pointer, readonly file: PluginEditorContext.Pointer, readonly group: PluginEditorContext.Pointer
        readonly index: NumberField, readonly enabled: BooleanField
        readonly keyLow: NumberField, readonly keyHigh: NumberField, readonly keyFade: NumberField, readonly rootKey: NumberField
        readonly velocityLow: NumberField, readonly velocityHigh: NumberField, readonly velocityFade: NumberField
        readonly transpose: NumberField, readonly tune: NumberField, readonly keyTrack: NumberField
        readonly gain: NumberField, readonly panning: NumberField, readonly sequence: NumberField
        readonly reverse: BooleanField, readonly oneShot: BooleanField
        readonly sampleStart: NumberField, readonly sampleEnd: NumberField
        readonly loopMode: NumberField, readonly loopStart: NumberField, readonly loopEnd: NumberField
        readonly loopFade: NumberField, readonly loopAlternate: BooleanField
    }

    export type Group = {
        readonly box: PluginEditorContext.Box
        readonly device: PluginEditorContext.Pointer, readonly zones: PluginEditorContext.Field, readonly index: NumberField, readonly label: StringField
        readonly roundRobin: NumberField, readonly choke: NumberField, readonly trigger: NumberField
    }

    export type Modulation = {
        readonly box: PluginEditorContext.Box
        readonly device: PluginEditorContext.Pointer, readonly index: NumberField
        readonly source: NumberField, readonly target: NumberField, readonly amount: NumberField
    }

    export const ZoneBox = "SamplerZoneBox"
    export const GroupBox = "SamplerGroupBox"
    export const ModulationBox = "SamplerModulationBox"

    export const zone = ({fields}: Pick<Access, "fields">, box: PluginEditorContext.Box): Zone => {
        const number = (name: string) => fields.number(name, box)
        const boolean = (name: string) => fields.boolean(name, box)
        return {
            box, device: fields.pointer("device", box), file: fields.pointer("file", box), group: fields.pointer("group", box),
            index: number("index"), enabled: boolean("enabled"),
            keyLow: number("keyLow"), keyHigh: number("keyHigh"), keyFade: number("keyFade"), rootKey: number("rootKey"),
            velocityLow: number("velocityLow"), velocityHigh: number("velocityHigh"), velocityFade: number("velocityFade"),
            transpose: number("transpose"), tune: number("tune"), keyTrack: number("keyTrack"),
            gain: number("gain"), panning: number("panning"), sequence: number("sequence"),
            reverse: boolean("reverse"), oneShot: boolean("oneShot"),
            sampleStart: number("sampleStart"), sampleEnd: number("sampleEnd"),
            loopMode: number("loopMode"), loopStart: number("loopStart"), loopEnd: number("loopEnd"),
            loopFade: number("loopFade"), loopAlternate: boolean("loopAlternate")
        }
    }

    export const group = ({fields}: Pick<Access, "fields">, box: PluginEditorContext.Box): Group => ({
        box, device: fields.pointer("device", box), zones: box.field("zones").unwrap("zones"),
        index: fields.number("index", box), label: fields.string("label", box),
        roundRobin: fields.number("roundRobin", box), choke: fields.number("choke", box), trigger: fields.number("trigger", box)
    })

    export const modulation = ({fields}: Pick<Access, "fields">, box: PluginEditorContext.Box): Modulation => ({
        box, device: fields.pointer("device", box), index: fields.number("index", box),
        source: fields.number("source", box), target: fields.number("target", box), amount: fields.number("amount", box)
    })

    const collection = (device: PluginEditorContext.Box, name: string): PluginEditorContext.Field => device.field(name).unwrap(name)

    export const zonesField = ({device}: Pick<Access, "device">): PluginEditorContext.Field => collection(device, "zones")
    export const groupsField = ({device}: Pick<Access, "device">): PluginEditorContext.Field => collection(device, "groups")
    export const modulationsField = ({device}: Pick<Access, "device">): PluginEditorContext.Field => collection(device, "modulations")

    // the zones in index order
    export const zones = (access: Pick<Access, "device" | "fields" | "boxes">): ReadonlyArray<Zone> =>
        access.boxes.collect(zonesField(access)).map(box => zone(access, box))

    export const groups = (access: Pick<Access, "device" | "fields" | "boxes">): ReadonlyArray<Group> =>
        access.boxes.collect(groupsField(access)).map(box => group(access, box))

    export const modulations = (access: Pick<Access, "device" | "fields" | "boxes">): ReadonlyArray<Modulation> =>
        access.boxes.collect(modulationsField(access)).map(box => modulation(access, box))

    // the group a zone is in, by the group's zones field
    export const groupOf = (access: Pick<Access, "device" | "fields" | "boxes">, target: Zone): Optional<Group> =>
        groups(access).find(entry => access.boxes.targetField(target.group) === entry.zones)

    export const sameGroup = ({boxes}: Pick<Access, "boxes">, left: Zone, right: Zone): boolean =>
        boxes.targetField(left.group) === boxes.targetField(right.group)

    export const count = ({boxes}: Pick<Access, "boxes">, field: PluginEditorContext.Field): int => boxes.collect(field).length

    // what an editor of the Sampler hands its helpers
    export const accessOf = ({box, fields, boxes, project}: PluginEditorContext): Access => ({
        device: box, fields, boxes, useSample: project.useSample,
        fileName: pointer => project.audioFile(pointer).mapOr(({name}) => name, "")
    })
}
