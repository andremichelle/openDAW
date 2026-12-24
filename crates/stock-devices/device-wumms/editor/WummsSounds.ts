import {SoundGroup, SoundPlayer} from "../../synth-parts/editor/SoundPlayer"

const Defaults = {pitch: 8, bend: 0.45, time: 0.2, pulseColour: 0.55, pulseLevel: 0.35, attack: 0, decay: 0.5, drive: 0.25, tone: 0.85}

export const WummsSounds: ReadonlyArray<SoundGroup> = [
    {
        name: "Klassisch", sounds: [
            {name: "Grundkick", knobs: {}},
            {name: "House", knobs: {pitch: 9.5, bend: 0.46, time: 0.24, pulseColour: 0.7, pulseLevel: 0.45, decay: 0.47, drive: 0.3}},
            {name: "Langer Bauch", knobs: {bend: 0.44, time: 0.04, pulseColour: 0.35, pulseLevel: 0.15, decay: 0.78, drive: 0.1, tone: 0.7}},
            {name: "Pappkarton", knobs: {pitch: 17, bend: 0.25, time: 0.3, pulseColour: 0.45, pulseLevel: 0.6, decay: 0.24, drive: 0.15, tone: 0.55}}
        ]
    },
    {
        name: "Weich", sounds: [
            {name: "Samt", knobs: {pitch: 9, bend: 0.22, time: 0.32, pulseColour: 0.2, pulseLevel: 0.08, attack: 0.05, decay: 0.55, drive: 0.05, tone: 0.5}},
            {name: "Herzschlag", knobs: {pitch: 7, bend: 0.15, time: 0.42, pulseColour: 0.1, pulseLevel: 0, attack: 0.25, decay: 0.45, drive: 0.1, tone: 0.38}},
            {name: "Unterwasser", knobs: {pitch: 5, bend: 0.3, time: 0.5, pulseColour: 0.15, pulseLevel: 0.1, attack: 0.12, decay: 0.72, drive: 0.15, tone: 0.3}}
        ]
    },
    {
        name: "Hart", sounds: [
            {name: "Techno", knobs: {pitch: 9, bend: 0.5, time: 0.27, pulseColour: 0.75, pulseLevel: 0.55, decay: 0.5, drive: 0.55, tone: 0.88}},
            {name: "Presslufthammer", knobs: {pitch: 12, bend: 0.6, time: 0.3, pulseColour: 0.85, pulseLevel: 0.8, decay: 0.52, drive: 0.95, tone: 0.92}},
            {name: "Schienbein", knobs: {pitch: 15, bend: 0.62, time: 0.14, pulseColour: 0.9, pulseLevel: 0.9, decay: 0.33, drive: 0.4, tone: 1}}
        ]
    },
    {
        name: "Verrückt", sounds: [
            {name: "Laserkick", knobs: {pitch: 14, bend: 0.85, time: 0.55, pulseColour: 0.6, pulseLevel: 0.3, decay: 0.55, drive: 0.35}},
            {name: "Gummiball", knobs: {pitch: 26, bend: 0.3, time: 0.42, pulseColour: 0.4, pulseLevel: 0.2, decay: 0.4, drive: 0.1, tone: 0.75}},
            {name: "Basston", knobs: {pitch: 12, bend: 0.12, time: 0.05, pulseColour: 0.5, pulseLevel: 0.15, attack: 0.05, decay: 0.75, drive: 0.35, tone: 0.55}}
        ]
    }
]

/** chooses the ready made kicks, the patterns stay */
export const WummsPlayer = new SoundPlayer(Defaults, WummsSounds, {})
