import {HelpDialog} from "../../step-machine/editor/HelpDialog"
import {PianoRollButton} from "../../step-machine/editor/PianoRollButton"

export const CubedHelp: HelpDialog.Entries = [
    ["Raster", "Links die Töne, oben die 16 Schritte eines Takts. Antippen setzt einen Ton, nochmal tippen löscht ihn. Wischen malt."],
    ...PianoRollButton.Help,
    ["Tasten 1–16", "Dasselbe in einer Reihe: Tippen schaltet einen Ton an oder aus, hoch- und runterziehen ändert die Tonhöhe."],
    ["Notes / Accent / Slide", "Was das Tippen auf die Tasten ändert: die Töne, die Betonung oder das Gleiten"],
    ["Wellenform", "Sägezahn klingt scharf und voll, Rechteck hohl"],
    ["Tuning", "Stimmt das ganze Instrument höher oder tiefer"],
    ["Cutoff", "Der wichtigste Regler: Filter. Links dumpf, rechts offen und hell."],
    ["Resonance", "Das typische Quietschen und Blubbern, genau an der Stelle, an der Cutoff steht"],
    ["Env Mod", "Wie weit jeder Ton den Filter von selbst aufreißt"],
    ["Decay", "Wie schnell der Filter danach wieder zugeht: links kurz und zackig, rechts lang"],
    ["Accent", "Betonte Töne werden lauter und schärfer. Der Regler sagt, wie viel, die Reihe, welche."],
    ["Slide", "Der Ton gleitet ohne neuen Anschlag in den nächsten"],
    ["Volume", "Gesamtlautstärke"],
    ["Würfel", "Erfindet eine zufällige Melodie"],
    ["< >", "Schiebt die ganze Melodie einen Schritt nach links oder rechts"],
    ["Length", "Nach wie vielen Schritten die Melodie von vorne beginnt"],
    ["Steps 16–64", "Welche 16 Schritte einer langen Melodie du gerade siehst"],
    ["Octave", "Zeigt höhere oder tiefere Töne im Raster"]
]
