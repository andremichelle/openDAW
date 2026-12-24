import type {MachineHints} from "../../step-machine/editor/MachineScreen"

const Hints: Readonly<Record<string, string>> = {
    drive: "Drive verzerrt: nach rechts wird die Kick fetter und dreckiger",
    tone: "Tone: links dumpf, rechts hell",
    pulseColour: "Der Klick am Anfang: links weich, rechts spitz",
    pulseLevel: "Wie laut der Klick am Anfang ist",
    attack: "Attack: links knallt es sofort, rechts schwillt es weich an",
    decay: "Decay: links kurz und trocken, rechts klingt es lange aus",
    pitch: "Pitch: der tiefe Grundton der Kick",
    bend: "Bend: wie hoch der Ton startet, bevor er herunterfällt",
    time: "Time: wie schnell er fällt. Links Klopfen, rechts Laser",
    accent: "Wie viel lauter betonte Schritte sind",
    swing: "Swing: jeder zweite Schritt kommt etwas später oder früher",
    volume: "Lautstärke von Wumms"
}

export const WummsHints: MachineHints = path => Hints[path]
