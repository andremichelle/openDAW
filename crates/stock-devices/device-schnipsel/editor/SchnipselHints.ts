import type {MachineHints} from "../../step-machine/editor/MachineScreen"

const Hints: Readonly<Record<string, string>> = {
    Sample: "Sample: welcher Klang auf diesem Part liegt. Drehen blättert",
    Start: "Start: weiter rechts fehlt der Anfang des Klangs",
    Length: "Length: nach links wird der Klang abgeschnitten",
    HiCut: "Hi Cut: nach links wird der Klang dumpfer",
    Speed: "Speed: links tiefer und langsamer, rechts höher und schneller",
    PitchInt: "EG Int: der Ton fällt oder steigt beim Anschlag",
    PitchAttack: "Wie langsam diese Tonbewegung beginnt",
    PitchDecay: "Wie lange diese Tonbewegung dauert",
    Level: "Lautstärke dieses Parts",
    Pan: "Pan: links oder rechts im Kopfhörer",
    Attack: "Attack: rechts blendet der Klang weich ein",
    Decay: "Decay: nach links klingt er kürzer aus",
    Delay: "Der Part kommt ein wenig später",
    bass: "Bass von allem: links weg, rechts mehr",
    treble: "Höhen von allem: links weg, rechts mehr",
    swing: "Swing: jeder zweite Schritt kommt etwas später oder früher",
    reverbMix: "Wie viel Hall die Parts mit REVERB bekommen",
    volume: "Lautstärke von Schnipsel"
}

/** the ten parts have the same knobs */
export const SchnipselHints: MachineHints = path => Hints[path.replace(/^part\d+/, "")]
