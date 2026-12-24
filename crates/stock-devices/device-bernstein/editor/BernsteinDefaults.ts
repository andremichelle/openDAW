/** what a new device is set to, a sound names only what differs */
export const BernsteinDefaults: Readonly<Record<string, number | boolean>> = {
    volume: 0, oscillatorModel: 0, filterModel: 0, voicingMode: 1, unison: 1, detune: 12, width: 0.6, glide: 0, drift: 0.3,
    octaveA: 0, octaveB: 0, octaveC: -1, tuneA: 0, tuneB: 0.07, tuneC: 0, shapeA: 0.4, shapeB: 0.4, shapeC: 0.7, levelA: 0.8,
    levelB: 0.6, levelC: 0.4, noise: 0, sync: false, sweep: 0, cross: 0, ring: 0, highPass: 10, cutoff: 1800, resonance: 0.15,
    drive: 0.25, character: 0, filterEnvelope: 0.3, filterKeys: 0.3, filterVelocity: 0.2, feedback: 0, attack: 0.01,
    decay: 0.6, sustain: 0.8, release: 0.35, velocity: 0.5, filterAttack: 0.01, filterDecay: 0.8, filterSustain: 0.4,
    filterRelease: 0.5, lfoAShape: 0, lfoARate: 5, lfoADelay: 0.4, lfoAPitch: 0, lfoAShapes: 0, lfoBShape: 1, lfoBRate: 0.25,
    lfoBFilter: 0, lfoBVolume: 0, lfoBSync: 0, chorus: 0.3, chorusRate: 0.5, echo: 0, echoTime: 4, echoFeedback: 0.4,
    hall: 0.2, hallSize: 0.6, phaser: 0, phaserRate: 0.3, arpeggio: 0, arpeggioTime: 2, arpeggioOctaves: 1,
    arpeggioLength: 0.5
}
