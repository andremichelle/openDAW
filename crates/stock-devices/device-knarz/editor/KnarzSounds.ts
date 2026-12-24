import {SoundGroup, SoundPlayer} from "../../synth-parts/editor/SoundPlayer"

const Defaults = {
    peak: 0.35, cutoff: 0.45, attack: 0, decay: 0.45, egInt: 0.35, lfoRate: 0.45, lfoInt: 0, lfoWave: 0, pitch1: 0, pitch2: 0.1, pitch3: -12,
    wave1: 0, wave2: 0, wave3: 0, lfoAmp: false, lfoPitch: false, lfoCutoff: true, sustain: false, ampEg: true
}

export const KnarzSounds: ReadonlyArray<SoundGroup> = [
    {
        name: "Rund und tief", sounds: [
            {name: "Grundbass", knobs: {}},
            {name: "Tiefer Teppich", knobs: {cutoff: 0.22, peak: 0.15, egInt: 0.1, decay: 0.7, sustain: true, wave3: 1}},
            {name: "Gummibass", knobs: {cutoff: 0.26, peak: 0.45, egInt: 0.45, decay: 0.35, pitch3: 0, pitch2: 0.05}},
            {name: "Holzbass", knobs: {cutoff: 0.24, peak: 0.1, egInt: 0.3, decay: 0.3, pitch2: 0, wave1: 1}}
        ]
    },
    {
        name: "Knarzig", sounds: [
            {name: "Säure", knobs: {cutoff: 0.28, peak: 0.82, egInt: 0.55, decay: 0.4, pitch2: 0, pitch3: 0}},
            {name: "Drei Sägen", knobs: {cutoff: 0.6, peak: 0.2, egInt: 0.25, decay: 0.6, sustain: true, pitch1: -0.15, pitch2: 0.15, pitch3: -12}},
            {name: "Motor", knobs: {cutoff: 0.42, peak: 0.5, egInt: 0.15, lfoInt: 0.3, lfoRate: 0.75, sustain: true, wave1: 1, wave3: 1}},
            {name: "Quinte", knobs: {cutoff: 0.5, peak: 0.3, egInt: 0.35, pitch2: 7, pitch3: -12}}
        ]
    },
    {
        name: "Bewegt", sounds: [
            {name: "Wabern", knobs: {cutoff: 0.38, peak: 0.45, egInt: 0, lfoRate: 0.62, lfoInt: 0.6, sustain: true, wave1: 1, wave2: 1}},
            {name: "Langsame Welle", knobs: {cutoff: 0.35, peak: 0.35, egInt: 0.05, lfoRate: 0.2, lfoInt: 0.5, sustain: true}},
            {name: "Zittern", knobs: {cutoff: 0.5, lfoAmp: true, lfoCutoff: false, lfoWave: 1, lfoRate: 0.7, lfoInt: 0.8, sustain: true}},
            {name: "Sirene", knobs: {cutoff: 0.55, peak: 0.4, lfoPitch: true, lfoCutoff: false, lfoRate: 0.5, lfoInt: 0.35, sustain: true, pitch3: 0}}
        ]
    }
]

/** chooses the ready made sounds, the sequences stay */
export const KnarzPlayer = new SoundPlayer(Defaults, KnarzSounds, {})
