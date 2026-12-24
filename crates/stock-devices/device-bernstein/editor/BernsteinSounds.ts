/** a ready made sound, everything it does not name is as in a new device */
export type BernsteinSound = { readonly name: string, readonly knobs: Readonly<Record<string, number | boolean>> }
export type BernsteinGroup = { readonly name: string, readonly sounds: ReadonlyArray<BernsteinSound> }

export const BernsteinSounds: ReadonlyArray<BernsteinGroup> = [
    {name: "Von vorne", sounds: [{name: "Grundklang", knobs: {}}]},
    {
        name: "Flächen", sounds: [
            {
                name: "Warmes Holz", knobs: {
                    volume: -5.5, oscillatorModel: 1, filterModel: 1, levelA: 0.7, levelB: 0.5, levelC: 0.35, shapeA: 0.15, lfoAShape: 1, lfoARate: 0.4, lfoADelay: 0, lfoAShapes: 0.6,
                    cutoff: 700, resonance: 0.1, filterEnvelope: 0.25, attack: 0.7, decay: 2, sustain: 0.85, release: 2.2, filterAttack: 1.6, filterDecay: 3, filterSustain: 0.5, filterRelease: 2.5,
                    chorus: 0.7, hall: 0.4, drift: 0.4
                }
            },
            {
                name: "Abendsonne", knobs: {
                    volume: -8, tuneA: -0.05, tuneB: 0.08, octaveC: -1, shapeA: 0.4, shapeB: 0.45, shapeC: 0.2, levelC: 0.5, cutoff: 500, filterEnvelope: 0.35, attack: 1.4, sustain: 1, release: 3,
                    filterAttack: 2.5, filterDecay: 4, filterSustain: 0.6, filterRelease: 3, lfoBRate: 0.12, lfoBFilter: 0.18, chorus: 0.5, hall: 0.5, hallSize: 0.75, drift: 0.5
                }
            },
            {
                name: "Weite Streicher", knobs: {
                    volume: -6.5, oscillatorModel: 2, shapeA: 0.55, levelA: 0.9, levelB: 0.15, levelC: 0.15, filterModel: 1, highPass: 140, cutoff: 2600, filterEnvelope: 0.12, attack: 0.5, sustain: 0.95, release: 1.6,
                    filterAttack: 1, filterDecay: 2, chorus: 0.6, hall: 0.45, width: 0.8
                }
            },
            {
                name: "Nebelbank", knobs: {
                    volume: -10.5, filterModel: 3, character: 0.5, shapeA: 0.3, shapeB: 0.4, octaveB: 0, tuneB: 7.02, levelB: 0.35, noise: 0.08, cutoff: 900, resonance: 0.45, filterEnvelope: 0.1, attack: 2, sustain: 1, release: 4,
                    lfoBRate: 0.07, lfoBFilter: 0.4, chorus: 0.5, echo: 0.25, echoTime: 6, echoFeedback: 0.5, hall: 0.65, hallSize: 0.85
                }
            },
            {
                name: "Glasdach", knobs: {
                    volume: -9.5, oscillatorModel: 1, levelA: 0.2, levelB: 0.7, levelC: 0, shapeA: 0.5, octaveA: 1, filterModel: 3, highPass: 250, cutoff: 3500, resonance: 0.3, filterEnvelope: 0.1, attack: 0.9, sustain: 0.8, release: 2.8,
                    lfoARate: 0.3, lfoAShapes: 0.4, chorus: 0.8, chorusRate: 0.8, hall: 0.6, hallSize: 0.8
                }
            },
            {
                name: "Dunkler Chor", knobs: {
                    volume: -10.5, unison: 2, detune: 14, width: 0.9, shapeA: 0.75, shapeB: 0.65, octaveC: 0, shapeC: 0.4, levelC: 0.3, filterModel: 2, cutoff: 650, resonance: 0.4, drive: 0.15, filterEnvelope: 0.08, attack: 1, sustain: 0.9, release: 2,
                    lfoAPitch: 0.1, lfoARate: 4.6, lfoADelay: 1.5, chorus: 0.6, hall: 0.5
                }
            }
        ]
    },
    {
        name: "Bässe", sounds: [
            {
                name: "Tiefes Fundament", knobs: {
                    volume: -1, voicingMode: 0, glide: 0.12, octaveA: -1, octaveB: -1, octaveC: -2, shapeA: 0.4, shapeB: 0.55, shapeC: 0.7, levelB: 0.4, levelC: 0.7, cutoff: 260, resonance: 0.15, drive: 0.5, filterEnvelope: 0.3,
                    attack: 0.003, decay: 0.8, sustain: 0.7, release: 0.12, filterAttack: 0.002, filterDecay: 0.35, filterSustain: 0.2, filterRelease: 0.15, chorus: 0, hall: 0, width: 0, drift: 0.2
                }
            },
            {
                name: "Dub Bass", knobs: {
                    volume: 1.5, voicingMode: 0, glide: 0.18, octaveA: -1, octaveB: -2, shapeA: 0.1, shapeB: 0, levelA: 0.8, levelB: 0.8, levelC: 0, cutoff: 220, drive: 0.35, filterEnvelope: 0.12, filterKeys: 0.5,
                    attack: 0.006, decay: 1.2, sustain: 0.8, release: 0.15, filterDecay: 0.3, filterSustain: 0.3, chorus: 0, hall: 0, width: 0, drift: 0.15
                }
            },
            {
                name: "Psy Bass", knobs: {
                    volume: 5.5, voicingMode: 0, octaveA: -1, shapeA: 0.4, levelA: 1, levelB: 0, levelC: 0, cutoff: 130, resonance: 0.3, drive: 0.55, filterEnvelope: 0.6, filterVelocity: 0, filterKeys: 0.5,
                    attack: 0.001, decay: 0.35, sustain: 0.4, release: 0.03, filterAttack: 0.001, filterDecay: 0.16, filterSustain: 0.05, filterRelease: 0.03, chorus: 0, hall: 0, width: 0, drift: 0
                }
            },
            {
                name: "Knurrer", knobs: {
                    volume: -1, voicingMode: 0, glide: 0.15, octaveA: -1, octaveB: -1, octaveC: -2, sync: true, sweep: 0.3, filterModel: 2, cutoff: 380, resonance: 0.65, drive: 0.7, filterEnvelope: 0.35,
                    attack: 0.003, decay: 0.7, sustain: 0.7, release: 0.12, filterAttack: 0.003, filterDecay: 0.4, filterSustain: 0.2, lfoBShape: 0, lfoBRate: 3, lfoBFilter: 0.12, chorus: 0.15, hall: 0.05, width: 0.2
                }
            },
            {
                name: "Gummiband", knobs: {
                    volume: 5, voicingMode: 0, glide: 0.3, oscillatorModel: 1, octaveA: -1, levelA: 0.4, levelB: 0.6, levelC: 0.7, shapeA: 0.3, filterModel: 0, cutoff: 200, resonance: 0.6, drive: 0.4, filterEnvelope: 0.42,
                    attack: 0.002, decay: 0.5, sustain: 0.5, release: 0.15, filterAttack: 0.002, filterDecay: 0.25, filterSustain: 0.1, chorus: 0.1, hall: 0.05, width: 0.1
                }
            }
        ]
    },
    {
        name: "Melodien", sounds: [
            {
                name: "Goldene Stimme", knobs: {
                    volume: 0.5, voicingMode: 0, glide: 0.25, shapeA: 0.4, shapeB: 0.4, tuneB: 0.09, octaveC: 0, tuneC: -0.08, shapeC: 0.4, cutoff: 1400, resonance: 0.3, drive: 0.4, filterEnvelope: 0.25,
                    attack: 0.02, sustain: 0.9, release: 0.4, lfoAPitch: 0.14, lfoADelay: 0.7, echo: 0.3, echoFeedback: 0.45, hall: 0.3
                }
            },
            {
                name: "Schrei nach Sync", knobs: {
                    volume: 0, voicingMode: 0, glide: 0.15, sync: true, sweep: 0.55, shapeB: 0.4, levelA: 0.2, levelB: 0.9, levelC: 0.2, filterModel: 1, cutoff: 3200, resonance: 0.2, drive: 0.5, filterEnvelope: 0.15,
                    attack: 0.004, sustain: 0.8, release: 0.3, filterAttack: 0.004, filterDecay: 0.9, filterSustain: 0.25, lfoAPitch: 0.1, echo: 0.3, hall: 0.25
                }
            },
            {
                name: "Flöte im Wald", knobs: {
                    volume: -3.5, voicingMode: 0, glide: 0.12, shapeA: 0, shapeB: 0.05, octaveB: 1, levelA: 0.9, levelB: 0.12, levelC: 0, noise: 0.07, filterModel: 3, cutoff: 1100, resonance: 0.2, drive: 0.1, filterEnvelope: 0.12,
                    attack: 0.07, sustain: 0.9, release: 0.35, filterAttack: 0.05, filterDecay: 0.4, lfoAPitch: 0.12, lfoARate: 4.8, lfoADelay: 0.5, chorus: 0.1, echo: 0.35, echoTime: 6, echoFeedback: 0.5, hall: 0.55
                }
            },
            {
                name: "Schwarm", knobs: {
                    volume: -7.5, oscillatorModel: 2, shapeA: 0.65, levelA: 1, levelB: 0.3, levelC: 0.3, filterModel: 1, highPass: 90, cutoff: 5200, filterEnvelope: 0.1, attack: 0.005, sustain: 0.9, release: 0.5, chorus: 0.2, echo: 0.2, hall: 0.3, width: 0.8
                }
            }
        ]
    },
    {
        name: "Tasten und Zupfen", sounds: [
            {
                name: "Dub Akkord", knobs: {
                    volume: 6, oscillatorModel: 1, levelA: 0.8, levelB: 0.4, levelC: 0.2, filterModel: 0, highPass: 120, cutoff: 420, resonance: 0.35, drive: 0.35, filterEnvelope: 0.42,
                    attack: 0.002, decay: 0.5, sustain: 0, release: 0.35, filterAttack: 0.002, filterDecay: 0.3, filterSustain: 0, filterRelease: 0.3, chorus: 0.4, echo: 0.6, echoTime: 4, echoFeedback: 0.65, hall: 0.4
                }
            },
            {
                name: "Bernstein Piano", knobs: {
                    volume: -0.5, shapeA: 0.12, shapeB: 0, octaveB: 1, tuneB: 0.03, levelB: 0.25, shapeC: 0.75, octaveC: 0, levelC: 0.12, filterModel: 0, cutoff: 700, resonance: 0.05, drive: 0.3, filterEnvelope: 0.3, filterVelocity: 0.6, velocity: 0.8,
                    attack: 0.002, decay: 3.5, sustain: 0, release: 0.5, filterAttack: 0.002, filterDecay: 1.2, filterSustain: 0, lfoBShape: 0, lfoBRate: 4.5, lfoBVolume: 0.15, chorus: 0.45, hall: 0.25
                }
            },
            {
                name: "Zupfharz", knobs: {
                    volume: -3, shapeA: 0.4, shapeB: 0.7, octaveB: 1, levelB: 0.35, levelC: 0, filterModel: 1, cutoff: 350, resonance: 0.45, filterEnvelope: 0.55, attack: 0.001, decay: 0.7, sustain: 0, release: 0.6,
                    filterAttack: 0.001, filterDecay: 0.35, filterSustain: 0, filterRelease: 0.4, chorus: 0.25, echo: 0.4, echoTime: 4, echoFeedback: 0.5, hall: 0.35
                }
            },
            {
                name: "Orgelpfeife", knobs: {
                    volume: -9, shapeA: 0, shapeB: 0, octaveB: 1, tuneB: 0.02, shapeC: 0, octaveC: -1, levelA: 0.8, levelB: 0.5, levelC: 0.7, cutoff: 3000, drive: 0.35, filterEnvelope: 0, attack: 0.008, sustain: 1, release: 0.12, chorus: 0.8, chorusRate: 1.2, hall: 0.35, velocity: 0.2
                }
            }
        ]
    },
    {
        name: "Bewegung", sounds: [
            {
                name: "Lange Reise", knobs: {
                    volume: -8, unison: 2, detune: 10, shapeA: 0.4, shapeB: 0.6, octaveB: -1, filterModel: 0, cutoff: 420, resonance: 0.55, drive: 0.4, filterEnvelope: 0.45, attack: 1.5, sustain: 1, release: 4,
                    filterAttack: 9, filterDecay: 9, filterSustain: 0.4, filterRelease: 4, lfoAShapes: 0.4, lfoARate: 0.2, chorus: 0.5, echo: 0.3, echoTime: 6, echoFeedback: 0.55, hall: 0.55, hallSize: 0.8
                }
            },
            {
                name: "Wellengang", knobs: {
                    volume: -7.5, noise: 0.25, levelA: 0.5, levelB: 0.4, filterModel: 0, cutoff: 600, resonance: 0.5, filterEnvelope: 0, attack: 1.5, sustain: 1, release: 4, lfoBShape: 0, lfoBRate: 0.1, lfoBFilter: 0.55, lfoBVolume: 0.4, chorus: 0.4, hall: 0.6, hallSize: 0.85
                }
            },
            {
                name: "Zufallsfunken", knobs: {
                    volume: -10, filterModel: 2, shapeA: 0.4, shapeB: 0.85, octaveB: 1, levelC: 0, cutoff: 800, resonance: 0.75, filterEnvelope: 0, attack: 0.05, sustain: 0.9, release: 1, lfoBShape: 4, lfoBRate: 8, lfoBFilter: 0.5,
                    chorus: 0.3, echo: 0.45, echoTime: 4, echoFeedback: 0.6, hall: 0.4
                }
            }
        ]
    },
    {
        name: "Muster", sounds: [
            {
                name: "Sternenlauf", knobs: {
                    volume: -1.5, arpeggio: 3, arpeggioTime: 0, arpeggioOctaves: 2, arpeggioLength: 0.35, shapeA: 0.4, shapeB: 0.7, octaveB: 1, levelB: 0.35, levelC: 0, filterModel: 1, cutoff: 500, resonance: 0.4, filterEnvelope: 0.42,
                    attack: 0.001, decay: 0.5, sustain: 0.2, release: 0.5, filterAttack: 0.001, filterDecay: 0.3, filterSustain: 0, chorus: 0.3, echo: 0.45, echoTime: 4, echoFeedback: 0.55, hall: 0.4
                }
            },
            {
                name: "Dub Pumpe", knobs: {
                    volume: 6, oscillatorModel: 1, levelB: 0.6, arpeggio: 5, arpeggioTime: 2, arpeggioLength: 0.25, filterModel: 0, highPass: 90, cutoff: 480, resonance: 0.4, drive: 0.4, filterEnvelope: 0.38,
                    attack: 0.002, decay: 0.5, sustain: 0.3, release: 0.25, filterAttack: 0.002, filterDecay: 0.25, filterSustain: 0, lfoBSync: 1, lfoBFilter: 0.3, chorus: 0.3, phaser: 0.4, phaserRate: 0.12, echo: 0.55, echoTime: 4, echoFeedback: 0.65, hall: 0.35
                }
            },
            {
                name: "Wobbel im Takt", knobs: {
                    volume: -2.5, voicingMode: 0, glide: 0.12, octaveA: -1, octaveB: -1, octaveC: -2, filterModel: 2, cutoff: 420, resonance: 0.55, drive: 0.6, feedback: 0.2, filterEnvelope: 0, attack: 0.004, sustain: 0.9, release: 0.15,
                    lfoBSync: 6, lfoBShape: 0, lfoBFilter: 0.5, chorus: 0.1, hall: 0.05, width: 0.2
                }
            },
            {
                name: "Glasglocken", knobs: {
                    volume: 0, arpeggio: 4, arpeggioTime: 2, arpeggioOctaves: 2, shapeA: 0, shapeB: 0, octaveB: 1, tuneB: 7.02, levelA: 0.5, levelB: 0.15, levelC: 0, ring: 0.6, cross: 0.12, filterModel: 1, cutoff: 6000, filterEnvelope: 0,
                    attack: 0.001, decay: 1.2, sustain: 0, release: 1.2, chorus: 0.3, echo: 0.35, echoTime: 6, echoFeedback: 0.5, hall: 0.55, hallSize: 0.75
                }
            },
            {
                name: "Düsenflug", knobs: {
                    volume: -5, oscillatorModel: 2, shapeA: 0.6, levelA: 0.9, levelB: 0.2, levelC: 0.2, noise: 0.08, filterModel: 1, highPass: 120, cutoff: 3000, filterEnvelope: 0.1, attack: 0.8, sustain: 1, release: 2.5,
                    phaser: 0.85, phaserRate: 0.1, chorus: 0.4, hall: 0.45, width: 0.8
                }
            },
            {
                name: "Wilder Rückläufer", knobs: {
                    volume: 3, voicingMode: 0, glide: 0.2, octaveA: -1, octaveB: -1, tuneB: 0.1, levelA: 0.5, levelB: 0.4, levelC: 0.3, feedback: 0.65, filterModel: 0, cutoff: 700, resonance: 0.35, drive: 0.55, filterEnvelope: 0.25,
                    attack: 0.003, sustain: 0.8, release: 0.3, filterDecay: 0.6, echo: 0.25, chorus: 0.15, hall: 0.15
                }
            }
        ]
    }
]
