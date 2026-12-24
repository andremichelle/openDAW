import type {SoundGroup} from "../../synth-parts/editor/SoundPlayer"

/** the ready made sounds, each says what differs from the defaults */
export const MurmelSounds: ReadonlyArray<SoundGroup> = [
    {name: "Von vorne", sounds: [{name: "Grundklang", knobs: {}}]},
    {
        name: "Zum Spielen", sounds: [
            {name: "Spieluhr", knobs: {soundA: 0.35, soundB: 0.2, soundC: 0.45, soundD: 0.65, release: 1.2, effectA: 0.45, effectD: 0.3}},
            {name: "Gummigitarre", knobs: {volume: 2.5, soundA: 0.4, soundB: 0.55, soundC: 0, soundD: 0.35, release: 0.2, effect: 4, effectA: 0.35, effectB: 0.3, effectC: 0.3, effectD: 0.4}},
            {name: "Glasmurmeln", knobs: {volume: 1.5, machine: 1, soundA: 0.45, soundB: 0.5, soundC: 0.4, soundD: 0, decay: 2, sustain: 0, release: 1.5, effect: 2, effectA: 0.55, effectB: 0.45, effectC: 0.3, effectD: 0.35}},
            {name: "Pixelheld", knobs: {volume: 1, machine: 4, soundA: 0.5, soundB: 0.25, soundC: 0, soundD: 0.1, attack: 0.001, decay: 0.8, sustain: 0.5, release: 0.1, effect: 2, effectA: 0.3, effectB: 0.35, effectC: 0, effectD: 0.3}},
            {name: "Robi singt", knobs: {volume: -10.5, machine: 3, soundA: 0.1, soundB: 0.5, soundC: 0.12, soundD: 0.3, attack: 0.05, sustain: 1, release: 0.4, wobbleTarget: 4, wobbleAmount: 0.12, wobbleRate: 5.2, wobbleDelay: 0.5, effectA: 0.4, effectD: 0.35}},
            {name: "Pustelied", knobs: {volume: -5, machine: 5, soundA: 0.45, soundB: 0.05, soundC: 0.3, soundD: 0.3, attack: 0.06, sustain: 1, release: 0.3, effectA: 0.6, effectD: 0.45}}
        ]
    },
    {
        name: "Weich und lang", sounds: [
            {name: "Schäfchenwolke", knobs: {volume: -3.5, machine: 2, soundA: 0.45, soundB: 0.55, soundC: 0.35, soundD: 0.12, attack: 0.9, sustain: 1, release: 2.5, effectA: 0.7, effectD: 0.5}},
            {name: "Leierhimmel", knobs: {volume: 3, machine: 2, soundA: 0.7, soundB: 0.35, soundC: 0.2, soundD: 0.05, attack: 0.4, sustain: 0.9, release: 1.5, effect: 4, effectA: 0.6, effectB: 0.25, effectC: 0.5, effectD: 0.3}},
            {name: "Windflaschen", knobs: {volume: -9, machine: 5, soundA: 0.8, soundB: 0.1, soundC: 0.35, soundD: 0.15, attack: 1.2, sustain: 1, release: 3, wobbleTarget: 1, wobbleAmount: 0.2, wobbleRate: 0.15, wobbleShape: 1, effectA: 0.85, effectB: 0.3, effectD: 0.6}},
            {name: "Roboterchor", knobs: {volume: -5, machine: 3, soundA: 0.5, soundB: 0.7, soundC: 0.25, soundD: 0.05, attack: 0.7, sustain: 1, release: 1.8, wobbleTarget: 0, wobbleAmount: 0.7, wobbleRate: 0.12, wobbleShape: 1, effect: 3, effectA: 0.2, effectB: 0.3, effectC: 0.4, effectD: 0.8}}
        ]
    },
    {
        name: "Bässe", sounds: [
            {name: "Knubbel", knobs: {volume: 5, machine: 1, soundA: 0.15, soundB: 0.35, soundC: 0.25, soundD: 0, attack: 0.002, decay: 0.8, sustain: 0.6, release: 0.12, effect: 4, effectA: 0, effectB: 0, effectC: 0.35, effectD: 0.5}},
            {name: "Tieftaucher", knobs: {volume: 4, machine: 5, soundA: 0.05, soundB: 0, soundC: 0, soundD: 0.3, attack: 0.005, sustain: 1, release: 0.15, effect: 4, effectA: 0, effectB: 0, effectC: 0.4, effectD: 0.7}},
            {name: "Schnarcher", knobs: {volume: 1, machine: 3, soundA: 0.75, soundB: 0.85, soundC: 0.05, soundD: 0, attack: 0.005, sustain: 1, release: 0.12, wobbleTarget: 0, wobbleAmount: 0.5, wobbleRate: 4, effect: 4, effectA: 0, effectB: 0, effectC: 0.2, effectD: 0.55}}
        ]
    },
    {
        name: "Spielt von selbst", sounds: [
            {name: "Murmelbahn", knobs: {volume: 2.5, soundA: 0.45, soundB: 0.25, soundC: 0.3, soundD: 0.6, release: 1.5, game: 1, gameA: 0.35, gameB: 0.55, gameC: 0.85, gameD: 0, effectA: 0.65, effectD: 0.45}},
            {name: "Murmeln im Takt", knobs: {volume: 6, machine: 1, soundA: 0.35, soundB: 0.4, soundC: 0.3, soundD: 0, decay: 0.6, sustain: 0, release: 0.5, game: 1, gameA: 0.4, gameB: 0.6, gameC: 0.85, gameD: 0.3, effect: 2, effectA: 0.55, effectB: 0.55, effectC: 0.2, effectD: 0.4}},
            {name: "Pingpongball", knobs: {volume: 5, machine: 1, soundA: 0.55, soundB: 0.25, soundC: 0.25, soundD: 0, decay: 0.4, sustain: 0, release: 0.3, game: 2, gameA: 0.35, gameB: 0.75, gameC: 0.5, gameD: 0, effectA: 0.4, effectD: 0.35}},
            {name: "Treppenball", knobs: {volume: 3, soundA: 0.6, soundB: 0.3, soundC: 0.1, soundD: 0.5, release: 0.8, game: 2, gameA: 0.3, gameB: 0.8, gameC: 0.72, gameD: 0.3, effect: 2, effectA: 0.55, effectB: 0.4, effectC: 0.2, effectD: 0.3}},
            {name: "Pixelraupe", knobs: {volume: 6, machine: 4, soundA: 0.45, soundB: 0.2, soundC: 0, soundD: 0, decay: 0.3, sustain: 0.3, release: 0.08, game: 3, gameA: 0.05, gameB: 0.5, gameC: 0.6, gameD: 0.4, effect: 2, effectA: 0.55, effectB: 0.5, effectC: 0.1, effectD: 0.35}},
            {name: "Nachtregen", knobs: {volume: -3, machine: 1, soundA: 0.45, soundB: 0.35, soundC: 0.35, soundD: 0, decay: 2.5, sustain: 0, release: 2, game: 4, gameA: 0.35, gameB: 0.5, gameC: 0.6, gameD: 0, effectA: 0.85, effectB: 0.3, effectD: 0.6}},
            {name: "Stolperrobi", knobs: {volume: -4, machine: 3, soundA: 0.3, soundB: 0.35, soundC: 0.15, soundD: 0.6, sustain: 1, release: 0.15, game: 3, gameA: 0.3, gameB: 0.7, gameC: 0.3, gameD: 0.6, effect: 5, effectA: 0.5, effectB: 0.6, effectC: 0.3, effectD: 0.2}}
        ]
    }
]
