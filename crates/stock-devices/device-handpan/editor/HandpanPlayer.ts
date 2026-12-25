import {SoundGroup, SoundPlayer} from "../../synth-parts/editor/SoundPlayer"
import {HandpanDefaults} from "./HandpanDefaults"

export const HandpanSounds: ReadonlyArray<SoundGroup> = [
    {
        name: "Handpan", sounds: [
            {name: "Warme Hände", knobs: {}},
            {name: "Abendwind", knobs: {scale: 1, touch: 0.25, ring: 0.65, shimmer: 0.45, pace: 0.2, reverb: 0.55}},
            {name: "Tiefer Traum", knobs: {scale: 2, touch: 0.1, ring: 0.75, shimmer: 0.3, body: 0.75, pace: 0.1, reverb: 0.7}},
            {name: "Morgensonne", knobs: {scale: 4, touch: 0.45, ring: 0.5, pace: 0.45, reverb: 0.4}},
            {name: "Basar", knobs: {scale: 5, touch: 0.6, ring: 0.4, body: 0.65, pace: 0.6, reverb: 0.3}},
            {name: "Glitzernd", knobs: {scale: 3, touch: 0.85, ring: 0.6, shimmer: 0.7, pace: 0.55, reverb: 0.55}}
        ]
    },
    {
        name: "Zungentrommel", sounds: [
            {name: "Regentropfen", knobs: {kind: 1, scale: 3, touch: 0.3, pace: 0.4}},
            {name: "Stiller See", knobs: {kind: 1, scale: 1, touch: 0.12, ring: 0.7, shimmer: 0.25, pace: 0.12, reverb: 0.65}},
            {name: "Schlaflied", knobs: {kind: 1, scale: 4, touch: 0.15, ring: 0.6, shimmer: 0.2, pace: 0.25, reverb: 0.5}},
            {name: "Mit Klöppeln", knobs: {kind: 1, scale: 0, touch: 0.8, ring: 0.45, body: 0.7, pace: 0.55, reverb: 0.3}}
        ]
    }
]

export const HandpanPlayer = new SoundPlayer(HandpanDefaults, HandpanSounds, {})
