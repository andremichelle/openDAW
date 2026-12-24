import {int, unitValue} from "@opendaw/lib-std"
import {MarbleKnob} from "../../synth-parts/editor/MarbleKnob"
import {MurmelLabels} from "../../device-murmel/editor/MurmelLabels"

/** what everything is called and does, in plain words */
export namespace ZappelLabels {
    export type Knobs = readonly [MarbleKnob, MarbleKnob, MarbleKnob, MarbleKnob]
    export type Sound = { readonly name: string, readonly hint: string, readonly knobs: Knobs, readonly start: ReadonlyArray<unitValue> }
    export type Track = { readonly name: string, readonly hint: string, readonly color: string, readonly sounds: ReadonlyArray<Sound> }
    export type Magic = { readonly name: string, readonly hint: string, readonly values: ReadonlyArray<string>, readonly start: int }
    export type Trick = { readonly name: string, readonly hint: string }

    const knob = (label: string, hint: string, steps?: ReadonlyArray<string>): MarbleKnob => ({label, hint, steps})
    const high = knob("Höhe", "Links tief, rechts hoch")
    const push = knob("Druck", "Rechts wird der Klang dick und kratzig")
    const drumKnobs: Knobs = [high, knob("Knick", "Wie weit der Ton am Anfang herunterfällt"), knob("Biss", "Links weich, rechts mit hartem Anschlag"), push]
    const snareKnobs: Knobs = [high, drumKnobs[1], knob("Schnarren", "Links nur die Trommel, rechts viel Geraschel"), push]
    const clapKnobs: Knobs = [high, knob("Gedränge", "Links klatschen alle zugleich, rechts durcheinander"), drumKnobs[2], push]
    const metalKnobs: Knobs = [high, knob("Schräg", "Verstimmt das Blech"), knob("Hell", "Links dunkel, rechts hell"), push]
    const drum = (name: string, hint: string, knobs: Knobs = drumKnobs): Sound => ({name, hint, start: [0.5, 0.5, 0.5, 0], knobs})
    const instruments: ReadonlyArray<Sound> = [...MurmelLabels.Machines, {
        name: "Säge", hint: "Der klassische fette Synthesizer", start: [0.35, 0.4, 0.3, 0.25],
        knobs: [knob("Offen", "Links dumpf, rechts hell"), knob("Schmatzen", "Jeder Ton öffnet sich kurz"), knob("Näseln", "Links weich, rechts pfeifend scharf"), knob("Breit", "Zwei Sägen, die sich reiben")]
    }]

    export const Tracks: ReadonlyArray<Track> = [
        {name: "Bumm", hint: "Die tiefe Trommel, der Puls", color: "#ff6b57", sounds: [
            drum("Rund", "Warm und weich, wie die berühmte 808"), drum("Hart", "Trocken und kräftig, wie die 909"),
            drum("Tief", "Lang und wummernd"), drum("Pappe", "Wie ein Karton"), drum("House", "Rund mit Klopfen, für gerade Beats"),
            drum("Techno", "Grollt nach, wie im Keller"), drum("Samt", "Sanft, für Downtempo"), drum("Dreckig", "Übersteuert und fett")]},
        {name: "Klatsch", hint: "Der Schlag dazwischen", color: "#ffa53d", sounds: [
            drum("Schnarre", "Die kleine Trommel", snareKnobs), drum("Hände", "Viele klatschen zugleich", clapKnobs),
            drum("Besen", "Weich gewischt", snareKnobs), drum("Rand", "Trockener Klick am Rand"), drum("Achtziger", "Dünn und spitz, wie die 808", snareKnobs),
            drum("Halle", "Klatschen in einem großen Raum", clapKnobs), drum("Knirsch", "Übersteuert, für Hip-Hop", snareKnobs), drum("Schnips", "Kurz und hoch", snareKnobs)]},
        {name: "Zisch", hint: "Die Becken, sie halten alles in Fluss", color: "#ffd94a", sounds: [
            drum("Zu", "Kurz und spitz", metalKnobs), drum("Offen", "Klingt nach", metalKnobs), drum("Schüttel", "Wie ein Ei mit Reis", metalKnobs),
            drum("Becken", "Lang und rauschend", metalKnobs), drum("Blech", "Klingelt metallisch", metalKnobs), drum("Fuß", "Mit dem Fuß getreten", metalKnobs),
            drum("Knall", "Das große Becken für den Anfang", metalKnobs), drum("Schellen", "Wie ein Schellenkranz", metalKnobs)]},
        {name: "Klick", hint: "Alles, was sonst noch klopft", color: "#8ee05f", sounds: [
            drum("Tom", "Runde Trommel"), drum("Conga", "Mit der Hand gespielt"), drum("Glocke", "Die Kuhglocke"), drum("Holz", "Zwei Hölzchen"),
            drum("Pauke", "Tief und lang"), drum("Triangel", "Hoch und lang"), drum("Laser", "Saust von oben herunter"), drum("Blase", "Ploppt nach oben")]},
        {name: "Bass", hint: "Der Bass, einen Ton nach dem anderen", color: "#3ed6c5", sounds: instruments},
        {name: "Melodie", hint: "Singt obendrüber", color: "#4fa8ff", sounds: instruments},
        {name: "Perlen", hint: "Laufen von selbst über die Töne des Akkords", color: "#a583ff", sounds: instruments},
        {name: "Akkord", hint: "Aus jedem Ton werden drei, die zusammenpassen", color: "#ff7ec6", sounds: instruments}
    ]

    /** the four dials, the same on every page */
    export const Colors: ReadonlyArray<string> = ["#3fcf8e", "#4a9dff", "#ffc83d", "#ff5a4f"]

    export type Page = { readonly name: string, readonly hint: string, readonly paths: ReadonlyArray<string>, readonly knobs?: Knobs }
    /** what the dials turn on the chosen track */
    export const Pages: ReadonlyArray<Page> = [
        {name: "Klang", hint: "Wie die Spur klingt", paths: ["ToneA", "ToneB", "ToneC", "ToneD"]},
        {name: "Form", hint: "Wie ein Ton kommt und geht", paths: ["Attack", "Decay", "Dark", "Dirt"], knobs: [
            knob("Anstieg", "Links sofort da, rechts schwillt er an"), knob("Ausklang", "Links kurz, rechts lang"),
            knob("Dumpf", "Nimmt die Höhen weg"), knob("Dreck", "Übersteuert die Spur")]},
        {name: "Ablauf", hint: "Jede Spur kann anders laufen", paths: ["Length", "Speed", "Octave", "Loose"], knobs: [
            knob("Schritte", "Nach so vielen fängt die Spur von vorn an. Ungleiche Längen verschieben sich gegeneinander"),
            knob("Tempo", "Wie schnell sie durch ihre Schritte läuft", ["1/4", "1/2", "1", "1 1/2", "2"]),
            knob("Oktave", "Höher oder tiefer", ["-2", "-1", "0", "+1", "+2"]), knob("Locker", "Links genau, rechts menschlich")]},
        {name: "Platz", hint: "Wo die Spur steht und wie laut sie ist", paths: ["Hall", "Echo", "Pan", "Level"], knobs: [
            knob("Hall", "Wie viel davon in den Raum geht"), knob("Echo", "Wie viel davon ins Echo geht"),
            knob("Seite", "Weiter links oder rechts"), knob("Laut", "Wie laut sie ist")]}
    ]
    /** what they turn for all tracks together */
    export const Mixer: Page = {name: "Mischer", hint: "Gilt für alle Spuren zusammen", paths: ["pump", "room", "echo", "swing"], knobs: [
        knob("Pumpen", "Der Bumm drückt die Instrumente kurz weg"), knob("Raum", "Vom Zimmer bis zur Halle"),
        knob("Echozeit", "Zeit zwischen den Echos, im Takt", MurmelLabels.Times), knob("Schwung", "Jeder zweite Schritt kommt später, das wippt")]}

    /** what a step can carry, the index is the number in its word */
    export const Magics: ReadonlyArray<Magic> = [
        {name: "Ohne", hint: "Nimmt den Zauber wieder weg", values: [], start: 0},
        {name: "Rattern", hint: "Mehrere Schläge in einem Schritt", values: ["2", "3", "4", "5", "6", "8", "12", "16"], start: 1},
        {name: "Nochmal", hint: "Der Schritt kommt mehrmals, die Spur wird dadurch länger", values: ["2 mal", "3 mal", "4 mal", "5 mal", "6 mal", "7 mal", "8 mal", "9 mal"], start: 0},
        {name: "Vielleicht", hint: "Spielt nur manchmal", values: ["fast immer", "3 von 4", "meistens", "halb-halb", "eher nicht", "1 von 4", "selten", "ganz selten"], start: 3},
        {name: "Jedes x. Mal", hint: "Spielt nur in jeder so vielten Runde", values: ["2.", "3.", "4.", "5.", "6.", "7.", "8.", "9."], start: 0},
        {name: "Treppe hoch", hint: "Jede Runde einen Ton höher, dann von vorn", values: ["2 Stufen", "3 Stufen", "4 Stufen", "5 Stufen", "6 Stufen", "7 Stufen", "8 Stufen", "9 Stufen"], start: 2},
        {name: "Treppe runter", hint: "Jede Runde einen Ton tiefer, dann von vorn", values: ["2 Stufen", "3 Stufen", "4 Stufen", "5 Stufen", "6 Stufen", "7 Stufen", "8 Stufen", "9 Stufen"], start: 2},
        {name: "Würfelton", hint: "Jedes Mal ein anderer Ton, der passt", values: ["± 1", "± 2", "± 3", "± 4", "± 5", "± 6", "± 7", "± 8"], start: 2},
        {name: "Rutschen", hint: "Gleitet vom letzten Ton herüber", values: ["schnell", "2", "3", "4", "5", "6", "7", "langsam"], start: 2},
        {name: "Knick", hint: "Fängt daneben an und biegt sich zurecht", values: ["-12", "-7", "-5", "-2", "+2", "+5", "+7", "+12"], start: 0},
        {name: "Stapeln", hint: "Legt passende Töne obendrauf", values: ["Terz", "Quinte", "Oktave", "Dreiklang", "Quinte + Oktave", "Vierklang", "Oktave tiefer", "Schwebend"], start: 3},
        {name: "Später", hint: "Kommt ein kleines Stück zu spät", values: ["1", "2", "3", "4", "5", "6", "7", "8"], start: 1},
        {name: "Hallwurf", hint: "Dieser eine Schritt fliegt in den Raum", values: ["1", "2", "3", "4", "5", "6", "7", "8"], start: 4}
    ]

    /** how loud and long a step is, set like magic, the index is the number in its word */
    export const Touches: ReadonlyArray<Magic & { readonly key: "loudness" | "length" }> = [
        {name: "Beto\u00ADnung", hint: "Wie laut der Schritt ist", key: "loudness", values: ["normal", "leise", "laut"], start: 2},
        {name: "Länge", hint: "Wie lang der Ton klingt", key: "length", values: ["normal", "kurz", "bis zum nächsten"], start: 2}
    ]

    /** the bit of a trick is its place */
    export const Tricks: ReadonlyArray<Trick> = [
        {name: "Hängen 1/4", hint: "Bleibt auf diesem Schlag hängen"}, {name: "Hängen 1/8", hint: "Bleibt hängen, doppelt so schnell"},
        {name: "Hängen 1/16", hint: "Bleibt hängen und rattert"}, {name: "Hängen 1/32", hint: "Bleibt hängen und schnarrt"},
        {name: "Bremse", hint: "Als würde jemand die Platte anhalten"}, {name: "Rück\u00ADwärts", hint: "Spielt in kleinen Stücken rückwärts"},
        {name: "Dumpfer", hint: "Macht langsam die Höhen zu"}, {name: "Dünner", hint: "Nimmt langsam den Bass weg"},
        {name: "Höher", hint: "Die Instrumente eine Oktave hoch"}, {name: "Tiefer", hint: "Die Instrumente eine Oktave runter"},
        {name: "Ohne Bass", hint: "Bumm und Bass machen Pause"}, {name: "Nur Trom\u00ADmeln", hint: "Die Instrumente machen Pause"},
        {name: "Mischen", hint: "Wirft die Schritte durcheinander"}, {name: "Doppelt", hint: "Jeder Schlag kommt zweimal"},
        {name: "Raum auf", hint: "Alles schwimmt im Hall"}, {name: "Krümel", hint: "Zerbröselt den Klang"}
    ]

    export const Scales: ReadonlyArray<Trick> = [
        {name: "Dur", hint: "Fröhlich"}, {name: "Moll", hint: "Traurig, ernst"}, {name: "Dorisch", hint: "Cool, für Downtempo"},
        {name: "Fünfton", hint: "Alles passt immer"}, {name: "Orient", hint: "Wüste und Gewürze"}, {name: "Lydisch", hint: "Verträumt"}
    ]
}
