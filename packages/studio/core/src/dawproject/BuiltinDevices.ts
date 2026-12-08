import {ifDefined, int, isDefined, UUID} from "@opendaw/lib-std"
import {Xml} from "@opendaw/lib-xml"
import {BoxGraph, Field, EffectDeviceSchemaBox} from "@opendaw/lib-box"
import {BoolParameterSchema, EqBandSchema, EqBandType, EqualizerSchema, ParameterDecoder, RealParameterSchema, Unit} from "@opendaw/lib-dawproject"
import {Pointers} from "@opendaw/studio-enums"
import {DawProjectIds} from "./DawProjectIds"
import {RevampBands} from "../RevampBands"
import {PluginDevices} from "@opendaw/studio-adapters"

export namespace BuiltinDevices {
    export const equalizer = (boxGraph: BoxGraph,
                              equalizer: EqualizerSchema,
                              field: Field<Pointers.MIDIEffectHost> | Field<Pointers.AudioEffectHost>,
                              index: int): EffectDeviceSchemaBox => {
        const mapOrder = (order?: int) => {
            switch (order) {
                case 1:
                case 2:
                    return 0
                case 3:
                case 4:
                    return 1
                case 5:
                case 6:
                    return 2
                default:
                    return 3
            }
        }
        const readPass = (schema: EqBandSchema, pass: RevampBands.Pass) => {
            const {order, frequency, q, enabled} = pass
            order.setValue(mapOrder(schema.order))
            if (isDefined(schema.freq?.value)) {frequency.setValue(ParameterDecoder.readValue(schema.freq))}
            ifDefined(schema.q?.value, value => q.setValue(value))
            ifDefined(schema.enabled?.value, value => enabled.setValue(value))
        }
        const readShelf = (schema: EqBandSchema, pass: RevampBands.Shelf) => {
            const {frequency, gain, enabled} = pass
            if (isDefined(schema.freq?.value)) {frequency.setValue(ParameterDecoder.readValue(schema.freq))}
            ifDefined(schema.gain?.value, value => gain.setValue(value))
            ifDefined(schema.enabled?.value, value => enabled.setValue(value))
        }
        const box = PluginDevices.createStockEffect(boxGraph, RevampBands.BoxType, field, index, equalizer.deviceName ?? "Revamp", {})
        const bands = RevampBands.of(box)
        const bells = {index: 0}
        equalizer.bands.forEach((band) => {
            switch (band.type) {
                case EqBandType.HIGH_PASS:
                    return readPass(band, bands.highPass)
                case EqBandType.LOW_PASS:
                    return readPass(band, bands.lowPass)
                case EqBandType.HIGH_SHELF:
                    return readShelf(band, bands.highShelf)
                case EqBandType.LOW_SHELF:
                    return readShelf(band, bands.lowShelf)
                case EqBandType.BELL: {
                    if (bells.index === 3) {return}
                    const bell = [bands.lowBell, bands.midBell, bands.highBell][bells.index++]
                    const {frequency, gain, q, enabled} = bell
                    if (isDefined(band.freq?.value)) {frequency.setValue(ParameterDecoder.readValue(band.freq))}
                    ifDefined(band.q?.value, value => q.setValue(value))
                    ifDefined(band.gain?.value, value => gain.setValue(value))
                    ifDefined(band.enabled?.value, value => enabled.setValue(value))
                    return
                }
                default:
                    console.warn(`Cannot map band type: ${band.type} to Revamp`)
                    return
            }
        })
        return box
    }

    export const revampBands = (box: EffectDeviceSchemaBox, ids: DawProjectIds): ReadonlyArray<EqBandSchema> => {
        const bands = RevampBands.of(box)
        const frequency = (pass: RevampBands.Pass | RevampBands.Shelf | RevampBands.Bell) => Xml.element({
            id: ids.of(pass.frequency.address), name: "Frequency", unit: Unit.HERTZ, min: 20.0, max: 20_000.0,
            value: pass.frequency.getValue()
        }, RealParameterSchema)
        const enabled = (pass: RevampBands.Pass | RevampBands.Shelf | RevampBands.Bell) => Xml.element({
            id: ids.of(pass.enabled.address), name: "Enabled", value: pass.enabled.getValue()
        }, BoolParameterSchema)
        const gain = (pass: RevampBands.Shelf | RevampBands.Bell) => Xml.element({
            id: ids.of(pass.gain.address), name: "Gain", unit: Unit.DECIBEL, min: -24.0, max: 24.0, value: pass.gain.getValue()
        }, RealParameterSchema)
        const q = (pass: RevampBands.Pass | RevampBands.Bell) => Xml.element({
            id: ids.of(pass.q.address), name: "Q", unit: Unit.LINEAR, min: 0.01, max: 10.0, value: pass.q.getValue()
        }, RealParameterSchema)
        const pass = (type: EqBandType, pass: RevampBands.Pass) => Xml.element({
            type, order: (pass.order.getValue() + 1) * 2, freq: frequency(pass), q: q(pass), enabled: enabled(pass)
        }, EqBandSchema)
        const shelf = (type: EqBandType, shelf: RevampBands.Shelf) => Xml.element({
            type, freq: frequency(shelf), gain: gain(shelf), enabled: enabled(shelf)
        }, EqBandSchema)
        const bell = (bell: RevampBands.Bell) => Xml.element({
            type: EqBandType.BELL, freq: frequency(bell), gain: gain(bell), q: q(bell), enabled: enabled(bell)
        }, EqBandSchema)
        return [
            pass(EqBandType.HIGH_PASS, bands.highPass),
            shelf(EqBandType.LOW_SHELF, bands.lowShelf),
            bell(bands.lowBell),
            bell(bands.midBell),
            bell(bands.highBell),
            shelf(EqBandType.HIGH_SHELF, bands.highShelf),
            pass(EqBandType.LOW_PASS, bands.lowPass)
        ]
    }
}
