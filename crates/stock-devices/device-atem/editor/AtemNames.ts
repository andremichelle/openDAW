import {int} from "@opendaw/lib-std"

// WASM CONTRACT: the mouthpiece and bore numbers of device-atem
export namespace AtemNames {
    export const Mouthpieces: ReadonlyArray<string> =
        ["Jet", "Reed", "Lips", "Double Reed", "Free Reed", "Vessel", "End-Blown", "Didgeridoo"]
    export const Bores: ReadonlyArray<string> = ["Cylindrical", "Conical", "Stopped", "Hybrid", "Flared"]
    export const Jet = 0
    export const Lips = 2
    export const DoubleReed = 3
    export const FreeReed = 4
    export const Vessel = 5
    export const EndBlown = 6
    export const Didgeridoo = 7
    // the knob Stiffness is called after what it bends on each mouthpiece
    export const StiffnessNames: ReadonlyArray<string> =
        ["Jet Length", "Stiffness", "Tension", "Stiffness", "Stiffness", "Jet Length", "Jet Length", "Tension"]

    export const isJet = (mouthpiece: int): boolean => mouthpiece === Jet || mouthpiece === EndBlown

    export const isLips = (mouthpiece: int): boolean => mouthpiece === Lips || mouthpiece === Didgeridoo

    // what the bore really is for a mouthpiece: jets are open or stopped, reeds and lips never stopped
    export const boreName = (mouthpiece: int, bore: int): string => {
        if (mouthpiece === Vessel) {return "Vessel"}
        if (isJet(mouthpiece)) {return bore === 2 ? "Stopped" : "Open"}
        return bore === 2 ? Bores[0] : Bores[bore] ?? Bores[0]
    }

    export const boreChoices = (mouthpiece: int): ReadonlyArray<int> => isJet(mouthpiece) ? [0, 2] : [0, 1, 3, 4]
}
