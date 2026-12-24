import type {HelpDialog} from "../../step-machine/editor/HelpDialog"
import {PianoRollButton} from "../../step-machine/editor/PianoRollButton"

/** everything in plain words */
export const ZappelHelp: HelpDialog.Entries = [
    ["Wofür ist das?", "Eine ganze Band in einem Gerät: vier Trommeln und vier Instrumente. Aufgebaut wie der OP-Z, nur steht auf jedem Knopf, was er gerade macht."],
    ["Schnell loslegen", "Tipp auf „P Ideen“, unten auf einen Beat, zum Beispiel „Nachtbus“, und dann auf ▶. Danach tippst du eine Figur an und veränderst ihre Spur."],
    ["Die Figuren", "Jede ist eine Spur und hüpft, wenn sie spielt. Antippen sucht sie aus."],
    ["Obere Reihe", "Die 16 Schritte der Spur. Antippen setzt einen, nochmal antippen nimmt ihn weg. Darüberwischen malt mehrere."],
    ["Schritt ändern", "Schritt halten und hoch oder runter ziehen: anderer Ton, bei Trommeln lauter oder leiser. Oder halten und unten eine Taste drücken. Hältst du ihn und tippst weiter rechts, wird der Ton lang."],
    ["Untere Tasten", "Zum Spielen. Matte Tasten passen nicht zur Tonart und spielen den nächsten passenden Ton. Bei Trommeln sind es acht verschiedene Klänge."],
    ["Die vier Regler", "Drehen an der Spur. Darunter wechselst du zwischen Klang, Form, Ablauf und Platz."],
    ["Spur", "Oben die acht Spuren, auf den dunklen Tasten die Klänge der Spur. ● würfelt einen neuen Klang, − und + schieben das Muster, ■ leert die Spur."],
    ["P Ideen", "Oben acht Speicher für Muster und daneben, wie viele hintereinander laufen. Unten neun fertige Beats und die Überraschung. Tippst du einen Beat nochmal an, bekommt das Lied auch sein Tempo. ⧉ kopiert eine Idee in eine andere."],
    ["Mischer", "Oben schaltest du Spuren stumm. Die Regler gelten dann für alle: Pumpen, Raum, Echozeit und Schwung."],
    ["Takt & Tonart", "Oben der Grundton, unten die Stimmung. − und + ändern das Tempo."],
    ["Zauber ✦", "Erst oben Schritte antippen, dann unten einen Zauber, darüber wie stark. So rattert ein Schritt, spielt nur manchmal oder klettert jede Runde höher."],
    ["Tricks", "Halten, während es läuft: hängen bleiben, bremsen, rückwärts. Mit ● werden sie in die obere Reihe aufgenommen."],
    ["Aufnehmen im Gerät", "● und ▶, dann spielen: Die Töne landen in den Schritten. Ohne ▶ füllt jede Taste einfach den nächsten Schritt."],
    ["Gedrückt halten", "Spur, P, Mischer, Tempo, Tricks und Zauber kannst du antippen oder halten. Beim Halten geht es nach dem Loslassen zurück."],
    ["Perlen und Akkord", "Beim Akkord macht jede Taste einen ganzen Dreiklang. Die Perlen laufen von selbst über seine Töne."],
    ...PianoRollButton.Help
]
