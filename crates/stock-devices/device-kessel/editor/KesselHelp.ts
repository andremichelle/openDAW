import {HelpDialog} from "../../step-machine/editor/HelpDialog"
import {PianoRollButton} from "../../step-machine/editor/PianoRollButton"

export const KesselHelp: HelpDialog.Entries = [
    ["Tasten 1–16", "Ein Takt in 16 kleinen Schritten. Antippen setzt einen Schlag, nochmal tippen löscht ihn. Wischen malt mehrere."],
    ...PianoRollButton.Help,
    ["BD, SD, …", "Die Instrumente. Antippen spielt den Klang und wählt aus, wessen Schläge die 16 Tasten zeigen."],
    ["BD · SD", "Bass Drum (Kick) · Snare Drum"],
    ["LT · MT · HT", "Tiefes, mittleres und hohes Tom, umschaltbar auf Conga"],
    ["RS · CP", "Rim Shot (Schlag auf den Rand) oder Clave (Holzstab) · Clap (Klatschen) oder Maracas (Rassel)"],
    ["CB · CY", "Cowbell (Kuhglocke) · Cymbal (Becken)"],
    ["OH · CH", "Open Hat (offene Hi-Hat, zischt lang) · Closed Hat (geschlossen, kurz). Die geschlossene stoppt die offene."],
    ["AC / Accent", "Betonung: Alle Schläge auf diesem Schritt werden lauter. Der Regler sagt, wie viel."],
    ["Level", "Lautstärke dieses Instruments"],
    ["Tune", "Tonhöhe: links tiefer, rechts höher"],
    ["Tone", "Klangfarbe: links dumpf, rechts hell. Bei der Kick: wie stark der Anschlag klickt."],
    ["Decay", "Ausklang: links kurz und trocken, rechts lang"],
    ["Snappy", "Wie stark der Teppich der Snare rasselt"],
    ["Pattern 1–16", "Speicherplätze für 16 Rhythmen. Während es läuft, wechselt er zum nächsten Takt."],
    ["1–16 / 17–32", "Erste oder zweite Hälfte eines langen Rhythmus"],
    ["Length", "Nach wie vielen Schritten der Rhythmus von vorne beginnt"],
    ["Groove", "Schiebt Schläge etwas vor oder zurück, damit es weniger nach Maschine klingt"],
    ["Rec", "An: Während es läuft, werden angetippte Instrumente in den Rhythmus geschrieben"],
    ["Menü Pattern", "Fertige Beispiel-Beats, Kopieren, Einfügen, Löschen"]
]
