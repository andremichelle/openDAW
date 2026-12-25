import {Sound, SoundGroup, SoundPlayer} from "../../synth-parts/editor/SoundPlayer"
import {ObertongesangDefaults} from "./ObertongesangDefaults"
import {ObertongesangField} from "./ObertongesangField"

const [khoomei, sygyt, kargyraa, ezengileer, choir] = ObertongesangField.Voices
const sound = (name: string, {knobs}: { readonly knobs: Sound["knobs"] }, more: Sound["knobs"]): Sound => ({name, knobs: {...knobs, ...more}})

export const ObertongesangSounds: ReadonlyArray<SoundGroup> = [
    {
        name: "Kehlgesang", sounds: [
            sound("Khöömej", khoomei, {}),
            sound("Sygyt", sygyt, {overtone: 9}),
            sound("Kargyraa", kargyraa, {overtone: 6, breathTime: 18}),
            sound("Ezengileer", ezengileer, {overtone: 9})
        ]
    },
    {
        name: "Von allein", sounds: [
            sound("Weite Steppe", sygyt, {wander: 0.45, overtone: 9, reverb: 0.5}),
            sound("Rauer Berg", kargyraa, {wander: 0.35, overtone: 8, reverb: 0.5}),
            sound("Wandernder Stern", choir, {wander: 0.35, focus: 0.75, overtone: 9, size: 0.35, swell: 0.5, breath: 0.5, reverb: 0.55})
        ]
    },
    {
        name: "Mantra", sounds: [
            sound("Mönche", kargyraa, {focus: 0.3, chant: 0.6, size: 0.35, breath: 0.5, breathTime: 18, reverb: 0.6}),
            sound("Om", choir, {chant: 1, focus: 0.25, swell: 0.5, breath: 0.65, breathTime: 13, reverb: 0.55}),
            sound("Nur summen", choir, {open: 0, focus: 0.15, size: 0.7, air: 0.3, swell: 0.5, breath: 0.6, reverb: 0.45}),
            sound("Kathedrale", choir, {vowel: 0.45, open: 0.9, focus: 0.1, size: 1, swell: 0.75, decay: 0.8, breath: 0.5, reverb: 0.85})
        ]
    }
]

export const ObertongesangPlayer = new SoundPlayer(ObertongesangDefaults, ObertongesangSounds, {})
