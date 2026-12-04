import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {Dx7Sysex} from "./Dx7Sysex"

// Moves a 155-byte DX7 voice into and out of Tubular's fields. The operators are OP1..OP6 (panel order), the voice
// stores OP6 first. Call `apply` inside an edit so a load is one undoable transaction.
export namespace TubularPreset {
    const OperatorFields: ReadonlyArray<string> = [
        "rate1", "rate2", "rate3", "rate4", "level1", "level2", "level3", "level4",
        "breakPoint", "leftDepth", "rightDepth", "leftCurve", "rightCurve",
        "rateScaling", "ampModSens", "velocitySens", "outputLevel", "mode", "coarse", "fine", "detune"
    ]
    const GlobalFields: ReadonlyArray<string> = [
        "pitchEnvelope.rate1", "pitchEnvelope.rate2", "pitchEnvelope.rate3", "pitchEnvelope.rate4",
        "pitchEnvelope.level1", "pitchEnvelope.level2", "pitchEnvelope.level3", "pitchEnvelope.level4",
        "algorithm", "feedback", "oscKeySync",
        "lfo.speed", "lfo.delay", "lfo.pmDepth", "lfo.amDepth", "lfo.sync", "lfo.wave",
        "pitchModSens", "transpose"
    ]
    const Operators = 6

    export const apply = (fields: PluginEditorContext.Fields, voice: Uint8Array): void => {
        for (let index = 0; index < Operators; index++) {
            const offset = (5 - index) * 21
            OperatorFields.forEach((name, key) => fields.number(`operators.${index}.${name}`).setValue(voice[offset + key]))
            fields.number(`operators.${index}.enabled`).setValue(1)
        }
        GlobalFields.forEach((path, index) => fields.number(path).setValue(voice[126 + index]))
        fields.string("label").setValue(Dx7Sysex.voiceName(voice))
        const voiceLoad = fields.number("voiceLoad")
        voiceLoad.setValue(voiceLoad.getValue() + 1)
    }

    export const read = (fields: PluginEditorContext.Fields): Uint8Array => {
        const voice = new Uint8Array(Dx7Sysex.PATCH_SIZE)
        for (let index = 0; index < Operators; index++) {
            const offset = (5 - index) * 21
            OperatorFields.forEach((name, key) => voice[offset + key] = fields.number(`operators.${index}.${name}`).getValue())
        }
        GlobalFields.forEach((path, index) => voice[126 + index] = fields.number(path).getValue())
        return Dx7Sysex.withName(voice, fields.string("label").getValue())
    }
}
