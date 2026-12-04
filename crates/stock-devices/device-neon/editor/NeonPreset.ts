import {Func} from "@opendaw/lib-std"
import type {PrimitiveField, PointerTypes} from "@opendaw/lib-box"
import {CzEnvelope, CzTone} from "./CzSysex"

type NumberField = PrimitiveField<number, PointerTypes>

// Writes a decoded CZ tone into a Neon by its field paths (raw hardware values, lossless). Call inside an edit, so
// a preset load is one undoable transaction.
export namespace NeonPreset {
    const applyEnvelope = (field: Func<string, NumberField>, index: number, source: CzEnvelope): void => {
        for (let stage = 0; stage < 8; stage++) {
            field(`envelopes.${index}.rate${stage + 1}`).setValue(source.rates[stage] ?? 0)
            field(`envelopes.${index}.level${stage + 1}`).setValue(source.levels[stage] ?? 0)
        }
        field(`envelopes.${index}.sustain`).setValue(source.sustain)
        field(`envelopes.${index}.end`).setValue(source.end)
    }

    export const apply = (field: Func<string, NumberField>, tone: CzTone): void => {
        field("lineSelect").setValue(tone.lineSelect)
        field("modulation").setValue(tone.modulation)
        field("octave").setValue(tone.octave)
        // the .syx note and fine pair folds into one cents value (60 fine steps per semitone)
        const cents = tone.detuneNote * 100.0 + tone.detuneFine * (100.0 / 60.0)
        field("detune").setValue(Math.max(-4800.0, Math.min(4800.0, cents)))
        field("vibrato.wave").setValue(tone.vibratoWave)
        field("vibrato.delay").setValue(tone.vibratoDelay)
        field("vibrato.rate").setValue(tone.vibratoRate)
        field("vibrato.depth").setValue(tone.vibratoDepth)
        tone.lines.forEach((line, lineIndex) => {
            field(`lines.${lineIndex}.wave1`).setValue(line.wave1)
            field(`lines.${lineIndex}.wave2`).setValue(line.wave2)
            field(`lines.${lineIndex}.dcwKeyFollow`).setValue(line.dcwKeyFollow)
            field(`lines.${lineIndex}.dcaKeyFollow`).setValue(line.dcaKeyFollow)
            applyEnvelope(field, lineIndex * 3, line.pitchEnv)
            applyEnvelope(field, lineIndex * 3 + 1, line.dcwEnv)
            applyEnvelope(field, lineIndex * 3 + 2, line.dcaEnv)
        })
    }
}
