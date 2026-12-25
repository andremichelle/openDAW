import {SoundGroup, SoundPlayer} from "../../synth-parts/editor/SoundPlayer"
import {DidgeridooDefaults} from "./DidgeridooDefaults"

export const DidgeridooSounds: ReadonlyArray<SoundGroup> = [
    {
        name: "Ruhig", sounds: [
            {name: "Lange Wellen", knobs: {}},
            {name: "Nur der Ton", knobs: {rhythm: 0, depth: 0, breath: 0.2, tongue: 0.25, open: 0.45, reverb: 0.35}},
            {name: "Tiefe Höhle", knobs: {speed: 0, tongue: 0.12, open: 0.35, air: 0.4, breath: 0.5, breathTime: 18, swell: 0.75, decay: 0.8, reverb: 0.75}},
            {name: "Sternenhimmel", knobs: {speed: 0, depth: 0.7, tongue: 0.5, open: 0.6, voice: 0.12, swell: 0.7, decay: 0.7, breathTime: 16, reverb: 0.6}}
        ]
    },
    {
        name: "Rhythmus", sounds: [
            {name: "Herzschlag", knobs: {rhythm: 4, speed: 3, depth: 0.6, tongue: 0.2, open: 0.5, breath: 0.2}},
            {name: "Traumzeit", knobs: {rhythm: 5, speed: 2, depth: 0.75, tongue: 0.3, open: 0.6, breath: 0.2}},
            {name: "Galopp", knobs: {rhythm: 3, speed: 4, depth: 0.7, tongue: 0.3, open: 0.65, breath: 0.15, reverb: 0.2}},
            {name: "Schaukel", knobs: {rhythm: 2, speed: 3, depth: 0.6, tongue: 0.4, open: 0.55, breath: 0.25}}
        ]
    },
    {
        name: "Wild", sounds: [
            {name: "Knurren", knobs: {voice: 0.6, speed: 2, depth: 0.45, tongue: 0.3, open: 0.6}},
            {name: "Buschfeuer", knobs: {voice: 0.4, air: 0.75, rhythm: 5, speed: 2, depth: 0.85, tongue: 0.45, open: 0.8, breath: 0.2}},
            {name: "Schnurrender Kater", knobs: {voice: 0.75, tongue: 0.1, open: 0.3, speed: 2, depth: 0.35, air: 0.45, reverb: 0.15}}
        ]
    }
]

export const DidgeridooPlayer = new SoundPlayer(DidgeridooDefaults, DidgeridooSounds, {})
