import {int, unitValue} from "@opendaw/lib-std"

/** what everything is called and does, in plain words */
export namespace MurmelLabels {
    /** `steps` names what a knob chooses from */
    export type Knob = { readonly label: string, readonly hint: string, readonly steps?: ReadonlyArray<string> }
    type Four<T> = readonly [T, T, T, T]
    /** a machine, an effect or a game with its four knobs and where they stand when it is chosen */
    export type Kind = { readonly name: string, readonly hint: string, readonly knobs: Four<Knob>, readonly start: Four<unitValue> }
    export type Page = {
        readonly name: string
        readonly hint: string
        readonly paths: Four<string>
        /** the parameter that chooses what the knobs are */
        readonly choice?: { readonly path: string, readonly kinds: ReadonlyArray<Kind> }
        readonly knobs?: Four<Knob>
    }

    const knob = (label: string, hint: string, steps?: ReadonlyArray<string>): Knob => ({label, hint, steps})

    export const Times: ReadonlyArray<string> = ["1/16", "1/8 T", "1/8", "1/4 T", "1/8 .", "1/4", "1/4 .", "1/2"]
    const Grids: ReadonlyArray<string> = ["Frei", "1/16", "1/8", "1/4"]
    const Octaves: ReadonlyArray<string> = ["1", "2", "3", "4"]
    const grid = knob("Takt", "Frei, oder jeder Ton wartet auf den nächsten Schlag", Grids)
    const amount = (hint: string): Knob => knob("Menge", hint)
    const nothing = knob("–", "Hier gerade ohne Aufgabe")

    export const Machines: ReadonlyArray<Kind> = [
        {
            name: "Saite", hint: "Gezupft, von Gitarre bis Glocke", start: [0.55, 0.3, 0.05, 0.6],
            knobs: [knob("Hell", "Links dumpf wie mit dem Daumen, rechts hell wie mit dem Plektrum"), knob("Zupfen", "Links in der Mitte gezupft: rund. Rechts am Rand: dünn"),
                knob("Metall", "Links Saite, rechts Metallstab und Glocke"), knob("Klingt", "Wie lange die Saite nachklingt")]
        },
        {
            name: "Stern", hint: "Klar, glasig, glockig", start: [0.35, 0.45, 0.45, 0],
            knobs: [knob("Zacken", "Welcher zweite Ton mitschwingt. Jede Stufe eine neue Farbe", ["1/2", "1", "1,4", "2", "2,8", "3", "3,5", "4", "5,4", "7"]),
                knob("Funkeln", "Wie hell und wild er funkelt"), knob("Glühen", "Wie lange das Funkeln bleibt, ganz rechts für immer"), knob("Kratzen", "Macht ihn rau")]
        },
        {
            name: "Wolke", hint: "Weich und breit, für Flächen", start: [0.5, 0.5, 0.3, 0.1],
            knobs: [knob("Farbe", "Links weich, rechts strahlend"), knob("Weite", "Wie weit die Töne auseinander schweben"),
                knob("Höhe", "Mischt höhere Töne dazu"), knob("Luft", "Wind in der Wolke")]
        },
        {
            name: "Robi", hint: "Ein Roboter, der A E I O U singt", start: [0.1, 0.5, 0.1, 0.25],
            knobs: [knob("Mund", "Welchen Vokal er singt", ["A", "E", "I", "O", "U"]), knob("Kopf", "Links klein und piepsig, rechts groß und tief"),
                knob("Heiser", "Links klar, rechts flüstert er"), knob("Plappern", "Er bewegt den Mund von selbst")]
        },
        {
            name: "Pixel", hint: "Klingt wie eine alte Spielkonsole", start: [0.4, 0.15, 0, 0],
            knobs: [knob("Dünn", "Links voll, rechts dünn und nasal"), knob("Grob", "Macht den Klang pixelig"),
                knob("Hüpfen", "Der Ton springt schnell in Stufen, wie bei alten Spielen"), knob("Rutschen", "Jeder Ton rutscht von oben herein")]
        },
        {
            name: "Flasche", hint: "Über eine Flasche gepustet", start: [0.4, 0.05, 0.2, 0.3],
            knobs: [knob("Pusten", "Wie viel Atem zu hören ist"), knob("Kippen", "Stärker gepustet springt der Ton höher"),
                knob("Flattern", "Lässt den Ton zittern"), knob("Hals", "Links pfeifend eng, rechts luftig weit")]
        }
    ]

    export const Effects: ReadonlyArray<Kind> = [
        {name: "Aus", hint: "Kein Effekt", start: [0, 0, 0, 0], knobs: [nothing, nothing, nothing, nothing]},
        {
            name: "Höhle", hint: "Hall, vom Zimmer bis zur Tropfsteinhöhle", start: [0.5, 0.4, 0.3, 0.35],
            knobs: [knob("Größe", "Wie groß die Höhle ist"), knob("Dunkel", "Dämpft die Höhen"), knob("Schweben", "Der Hall bewegt sich"), amount("Wie viel Hall")]
        },
        {
            name: "Pingpong", hint: "Echo, das hin und her springt", start: [0.55, 0.5, 0.15, 0.45],
            knobs: [knob("Abstand", "Zeit zwischen den Echos, im Takt", Times), knob("Wie oft", "Wie viele Echos kommen"), knob("Nebel", "Die Echos verschwimmen im Raum"), amount("Wie laut das Echo ist")]
        },
        {
            name: "Karussell", hint: "Der Klang dreht sich um dich", start: [0.35, 0.4, 0.5, 0.5],
            knobs: [knob("Tempo", "Wie schnell es dreht"), knob("Sog", "Zieht ein Rauschen durch den Klang"), knob("Links-Rechts", "Wie weit es um dich herum geht"), amount("Wie breit und schwebend")]
        },
        {
            name: "Leierband", hint: "Eine alte Kassette", start: [0.45, 0.3, 0.35, 0.35],
            knobs: [knob("Leiern", "Die Tonhöhe eiert"), knob("Tempo", "Wie schnell sie eiert"), knob("Dumpf", "Wie abgenutzt das Band ist"), knob("Dreck", "Zu laut aufgenommen")]
        },
        {
            name: "Stotterer", hint: "Bleibt hängen, im Takt", start: [0.5, 0.5, 0.2, 0.1],
            knobs: [knob("Länge", "Wie lang das Stück ist, das hängen bleibt", ["1/8", "1/8 T", "1/16", "1/32", "1/64"]), knob("Wie oft", "Links nie, rechts bei jedem Schlag"),
                knob("Bremse", "Wird beim Hängen langsamer und tiefer"), knob("Krümel", "Zerbröselt den Klang")]
        }
    ]

    export const Games: ReadonlyArray<Kind> = [
        {name: "Aus", hint: "Du spielst selbst", start: [0, 0, 0, 0], knobs: [nothing, nothing, nothing, nothing]},
        {
            name: "Trommel", hint: "Deine Töne purzeln als Murmeln herum", start: [0.4, 0.55, 0.8, 0.3],
            knobs: [knob("Schwere", "Links schweben sie fast, rechts fallen sie schnell"), knob("Drehen", "Wie schnell sich die Trommel dreht"),
                knob("Sprung", "Wie sehr die Murmeln abprallen"), grid]
        },
        {
            name: "Ball", hint: "Jeder Ton hüpft wie ein Ball", start: [0.4, 0.65, 0.5, 0],
            knobs: [knob("Höhe", "Aus welcher Höhe er fällt"), knob("Sprung", "Wie lange er weiterspringt"),
                knob("Treppe", "Bei jedem Sprung tiefer oder höher", ["-12", "-7", "-5", "-2", "0", "+2", "+5", "+7", "+12"]), grid]
        },
        {
            name: "Raupe", hint: "Krabbelt der Reihe nach über deine Töne", start: [0.05, 0.1, 0.3, 0.4],
            knobs: [knob("Schritte", "Wie schnell sie krabbelt", Times), knob("Weg", "Wo sie lang krabbelt", ["Hoch", "Runter", "Hin + her", "Zufall", "Gespielt"]),
                knob("Oktaven", "Wie weit sie klettert", Octaves), knob("Länge", "Links kurz getupft, rechts verbunden")]
        },
        {
            name: "Regen", hint: "Deine Töne tropfen zufällig herab", start: [0.4, 0.5, 0.4, 0.3],
            knobs: [knob("Tropfen", "Links tröpfelt es, rechts gießt es"), knob("Streuung", "Über wie viele Oktaven sie fallen", ["0", "± 1", "± 2"]),
                knob("Pfütze", "Wie lange jeder Tropfen klingt"), grid]
        }
    ]

    export const Targets: ReadonlyArray<string> = ["Gelb", "Pink", "Grün", "Blau", "Tonhöhe", "Lautstärke"]

    export const Pages: ReadonlyArray<Page> = [
        {name: "Klang", hint: "Such dir eine Klangfigur aus und spiel unten auf den Tasten", paths: ["soundA", "soundB", "soundC", "soundD"], choice: {path: "machine", kinds: Machines}},
        {
            name: "Verlauf", hint: "Wie ein Ton kommt, bleibt und geht", paths: ["attack", "decay", "sustain", "release"],
            knobs: [knob("Anstieg", "Links sofort da, rechts schwillt er an"), knob("Abfall", "Wie schnell er danach leiser wird"),
                knob("Halten", "Wie laut er bleibt, solange du drückst"), knob("Ausklang", "Wie lange er nach dem Loslassen klingt")]
        },
        {
            name: "Wackeln", hint: "Lässt einen Regler von selbst wackeln", paths: ["wobbleRate", "wobbleAmount", "wobbleShape", "wobbleDelay"],
            knobs: [knob("Tempo", "Wie schnell es wackelt"), knob("Stärke", "Wie weit es wackelt"),
                knob("Form", "Weich, eckig oder zufällig", ["Sinus", "Dreieck", "Säge", "Eckig", "Zufall"]), knob("Später", "Fängt erst nach so vielen Sekunden richtig an")]
        },
        {name: "Effekt", hint: "Was am Ende mit dem Klang passiert", paths: ["effectA", "effectB", "effectC", "effectD"], choice: {path: "effect", kinds: Effects}},
        {name: "Spiel", hint: "Halt ein paar Tasten und schau, was passiert", paths: ["gameA", "gameB", "gameC", "gameD"], choice: {path: "game", kinds: Games}}
    ]

    /** the knobs of a page while `kind` is chosen */
    export const knobsOf = ({choice, knobs}: Page, kind: int): Four<Knob> => choice?.kinds[kind].knobs ?? knobs ?? [nothing, nothing, nothing, nothing]

    /** the name of the step a knob from 0 to 1 is on */
    export const stepOf = (steps: ReadonlyArray<string>, value: unitValue): string => steps[Math.min(Math.floor(value * steps.length), steps.length - 1)]
}
