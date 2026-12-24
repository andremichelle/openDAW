import {SoundPlayer, Surprise} from "../../synth-parts/editor/SoundPlayer"
import {BernsteinDefaults} from "./BernsteinDefaults"
import {BernsteinSounds} from "./BernsteinSounds"

// these change without breaking a sound
const Surprises: Readonly<Record<string, Surprise>> = {
    cutoff: [0.12, 1], resonance: [0.15, 0.75], drive: [0.15, 1], character: [0.2, 1], filterEnvelope: [0.08, 1], shapeA: [0.25, 1], shapeB: [0.25, 1], shapeC: [0.25, 1],
    attack: [0.08, 1], decay: [0.12, 1], release: [0.08, 1], filterAttack: [0.1, 1], filterDecay: [0.15, 1], chorus: [0.25, 1], echo: [0.25, 1], hall: [0.2, 1],
    lfoBFilter: [0.12, 1], lfoAShapes: [0.3, 1]
}

/** chooses the ready made sounds */
export const BernsteinPlayer = new SoundPlayer(BernsteinDefaults, BernsteinSounds, Surprises)
