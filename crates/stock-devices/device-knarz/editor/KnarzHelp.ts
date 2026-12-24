import {HelpDialog} from "../../step-machine/editor/HelpDialog"
import {PianoRollButton} from "../../step-machine/editor/PianoRollButton"

export const KnarzHelp: HelpDialog.Entries = [
    ["Schnell loslegen", "„Lines“ antippen, eine Basslinie wählen, ▶ drücken und an Cutoff und Peak drehen."],
    ...PianoRollButton.Help,
    ["VCO", "Die drei Oszillatoren, also die Tonquellen. Pitch 1–3 verstimmt jeden um bis zu eine Oktave."],
    ["VCF Cutoff / Peak", "Der Filter. Cutoff: links dumpf, rechts hell. Peak: lässt ihn schmatzen."],
    ["LFO Rate / Int", "Eine Bewegung, die sich ständig wiederholt. Rate: wie schnell, Int: wie stark."],
    ["EG Attack / Decay", "Attack: wie weich der Ton einsetzt. Decay: wie lange er ausklingt."],
    ["EG Int", "Wie weit jeder Ton den Filter aufreißt"],
    ["Octave", "Wie hoch die 16 Tasten spielen"],
    ["Tempo", "Tempo des ganzen Projekts"],
    ["STEP MODE an", "Die 16 Tasten sind die 16 Schritte. Antippen: an oder aus. Wischen malt. Hoch oder runter ziehen ändert den Ton. Neue Schritte bekommen den zuletzt gespielten Ton."],
    ["STEP MODE aus", "Die 16 Tasten sind eine Klaviatur ab A. So startet ein neues Gerät: antippen und es klingt."],
    ["EMPTY im Display", "▶ läuft, aber es sind noch keine Schritte gesetzt. STEP MODE antippen und Schritte setzen, oder oben ein Beispiel wählen."],
    ["▶ / ●", "Play und Stopp / Aufnahme: Was du auf den Tasten spielst, wird aufgenommen."],
    ["VCO1–3", "Wählt, welchen Oszillator du spielst und bearbeitest. Die ganze Gruppe leuchtet mit."],
    ["MEMORY", "8 Speicher für Sequenzen. Danach eine der Tasten 1–8 antippen lädt sie, im Takt."],
    ["FUNC", "Einmal antippen, dann gilt für die nächste Taste ihre zweite Funktion, die klein daran steht. Oder festhalten und mehrere Tasten nacheinander drücken."],
    ["Kleine Lampen unter den Tasten", "Orange: Diese Funktion ist an, zum Beispiel nach FUNC + 11 das Sustain. Grün: Hier spielt gerade die Sequenz."],
    ["Mehrere Finger", "Tasten spielen, über die Tasten wischen und gleichzeitig Regler drehen geht zusammen. Beim Wischen gleitet der Ton mit."],
    ["FUNC + MEMORY = Write", "Danach 1–8 antippen: Die Sequenz wird dorthin kopiert."],
    ["FUNC + STEP MODE = Slide Edit", "Tasten wählen, welche Schritte in den nächsten Ton gleiten. FUNC beendet."],
    ["FUNC + ▶ = Active Step", "Schritte ganz überspringen, die Sequenz wird dadurch kürzer. FUNC beendet."],
    ["FUNC + ● = Step Rec", "Schritt für Schritt eingeben: Taste spielen, beim Loslassen geht es weiter. ▶ hört den Schritt an und geht weiter, ● löscht ihn und geht weiter. FUNC beendet."],
    ["FUNC + VCO1–3 = Mute", "Schaltet den Oszillator stumm. Solange FUNC leuchtet, zeigen die Lampen, welche an sind."],
    ["FUNC + 1–3 VCO Group", "1: jeder VCO hat eine eigene Sequenz (auch für Akkorde). 2: VCO1 und 2 zusammen, 3 allein. 3: alle zusammen, am fettesten."],
    ["FUNC + 4–6 LFO Target", "Was der LFO bewegt: Lautstärke, Tonhöhe, Cutoff"],
    ["FUNC + 7 LFO Wave", "Aus: Dreieck (weich). Leuchtet: Rechteck (springt), startet mit jedem Ton neu."],
    ["FUNC + 8–10 VCO Wave", "Aus: Sägezahn. Leuchtet: Rechteck."],
    ["FUNC + 11 / 12", "Sustain: Ton bleibt stehen, solange er gehalten wird. Amp EG: Die Hüllkurve steuert die Lautstärke."],
    ["FUNC + 13–16 Clear", "Löscht Slides, Active Steps oder die Sequenz des gewählten VCOs, 16 löscht alles. Nochmal holt es zurück."]
]
