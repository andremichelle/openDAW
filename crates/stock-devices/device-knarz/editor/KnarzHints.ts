import type {MachineHints} from "../../step-machine/editor/MachineScreen"

const Hints: Readonly<Record<string, string>> = {
    octave: "Octave: wie hoch die 16 Tasten spielen",
    peak: "Peak: lässt den Filter schmatzen und pfeifen",
    cutoff: "Cutoff: links dumpf, rechts hell. Der wichtigste Regler",
    lfoRate: "Wie schnell das Wabern läuft",
    lfoInt: "Wie stark es wabert. Ganz links ist es aus",
    attack: "Attack: links knallt der Ton sofort, rechts schwillt er an",
    decay: "Decay: links kurz und zupfig, rechts lang",
    egInt: "EG Int: wie weit jeder Ton den Filter aufreißt",
    pitch1: "Verstimmt die erste Tonquelle. Ein wenig macht es breit",
    pitch2: "Verstimmt die zweite Tonquelle. Ein wenig macht es breit",
    pitch3: "Verstimmt die dritte Tonquelle. −12 ist eine Oktave tiefer",
    volume: "Lautstärke von Knarz"
}

export const KnarzHints: MachineHints = path => Hints[path]
