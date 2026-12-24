import {SoundPlayer} from "../../synth-parts/editor/SoundPlayer"
import {MurmelDefaults} from "./MurmelDefaults"
import {MurmelSounds} from "./MurmelSounds"

/** chooses the ready made sounds */
export const MurmelPlayer = new SoundPlayer(MurmelDefaults, MurmelSounds, {
    machine: [0.6, 1], soundA: [0.3, 1], soundB: [0.3, 0.8], soundC: [0.25, 0.8], soundD: [0.2, 0.7], decay: [0.1, 1], release: [0.1, 0.9],
    effectA: [0.3, 1], effectB: [0.25, 0.7], effectC: [0.3, 0.8], effectD: [0.2, 0.6], gameA: [0.25, 1], gameB: [0.2, 0.85], gameC: [0.25, 0.9]
})
