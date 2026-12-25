import {SoundGroup, SoundPlayer} from "../../synth-parts/editor/SoundPlayer"
import {ObertongesangDefaults} from "./ObertongesangDefaults"

export const ObertongesangSounds: ReadonlyArray<SoundGroup> = [
    {
        name: "Obertöne", sounds: [
            {name: "Weite Steppe", knobs: {}},
            {name: "Wandernder Stern", knobs: {wander: 0.35, focus: 0.75, overtone: 9, size: 0.35, reverb: 0.55}},
            {name: "Klarer Pfiff", knobs: {focus: 0.95, size: 0, vowel: 0.1, overtone: 10, breath: 0.25, air: 0.1}},
            {name: "Sternschnuppen", knobs: {wander: 0.75, focus: 0.85, overtone: 12, size: 0.6, reverb: 0.7}}
        ]
    },
    {
        name: "Mantra", sounds: [
            {name: "Om", knobs: {chant: 1, focus: 0.25, size: 0.6, breath: 0.65, breathTime: 13, reverb: 0.55}},
            {name: "Nur summen", knobs: {open: 0, focus: 0.15, size: 0.7, air: 0.3, breath: 0.6}},
            {name: "Mönche", knobs: {throat: 0.75, chant: 0.6, focus: 0.35, overtone: 10, size: 0.35, breathTime: 18, reverb: 0.6}}
        ]
    },
    {
        name: "Chor", sounds: [
            {name: "Kathedrale", knobs: {vowel: 0.45, open: 0.9, focus: 0.1, size: 1, swell: 0.75, decay: 0.8, reverb: 0.85}},
            {name: "Hauch", knobs: {vowel: 0.3, open: 0.6, focus: 0.3, size: 0.9, air: 0.85, swell: 0.7, decay: 0.7, breath: 0.8, reverb: 0.7}},
            {name: "Tiefe Kehle", knobs: {throat: 1, vowel: 0.3, focus: 0.6, overtone: 12, size: 0, breath: 0.35, reverb: 0.35}}
        ]
    }
]

export const ObertongesangPlayer = new SoundPlayer(ObertongesangDefaults, ObertongesangSounds, {})
