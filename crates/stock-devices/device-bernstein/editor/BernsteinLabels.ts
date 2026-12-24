/** what everything is called and does, in plain words */
export namespace BernsteinLabels {
    export type Block = { readonly title: string, readonly knobs: ReadonlyArray<string> }
    type Card = readonly [name: string, hint: string]
    type Info = readonly [label: string, hint: string]

    export const Pages: ReadonlyArray<string> = ["Spielen", "Töne", "Filter", "Verlauf", "Bewegung", "Raum"]
    export const PageHints: ReadonlyArray<string> = [
        "Klang antippen und unten auf den Tasten spielen",
        "Woraus der Klang gemacht ist",
        "Macht den Klang dunkel oder hell. Zieh mit dem Finger im Bild",
        "Wie ein Ton kommt, bleibt und geht",
        "Was sich von selbst bewegt",
        "Breite, Echo und Hall"
    ]

    export const Oscillators: ReadonlyArray<Card> = [
        ["Trio", "Drei Töne zum Mischen. Fett, für alles"], ["Puls", "Ein schlanker Ton. Seidig, für Flächen"], ["Schwarm", "Sieben Sägen. Riesig und breit"]
    ]
    export const Filters: ReadonlyArray<Card> = [
        ["Leiter", "Cremig und rund"], ["Samt", "Sauber, Bass bleibt"], ["Biss", "Rau und frech"], ["Welle", "Sanft bis hohl"]
    ]
    export const Voicings: ReadonlyArray<string> = ["Ein Ton", "Akkorde"]
    export const LfoShapes: ReadonlyArray<string> = ["Sinus", "Dreieck", "Säge", "Eckig", "Zufall"]
    export const LfoSyncs: ReadonlyArray<string> = ["Frei", "4 Takte", "2", "1", "1/2", "1/4", "1/8", "1/16"]
    export const Times: ReadonlyArray<string> = ["1/16", "1/8 T", "1/8", "1/4 T", "1/8 .", "1/4", "1/4 .", "1/2"]
    export const Orders: ReadonlyArray<string> = ["Aus", "Hoch", "Runter", "Hin + her", "Zufall", "Gespielt"]

    export const Knobs: Readonly<Record<string, Info>> = {
        octaveA: ["Oktave", "Ganze Oktaven tiefer oder höher"], octaveB: ["Oktave", "Ganze Oktaven tiefer oder höher"], octaveC: ["Oktave", "Ganze Oktaven tiefer oder höher"],
        tuneA: ["Stimmung", "Ganz wenig verstimmt klingt warm, 7 Halbtöne klingt kräftig"],
        tuneB: ["Stimmung", "Ganz wenig verstimmt klingt warm, 7 Halbtöne klingt kräftig"],
        tuneC: ["Stimmung", "Ganz wenig verstimmt klingt warm, 7 Halbtöne klingt kräftig"],
        shapeA: ["Form", "Links weich, Mitte scharf, rechts dünn und nasal"], shapeB: ["Form", "Links weich, Mitte scharf, rechts dünn und nasal"],
        shapeC: ["Form", "Links weich, Mitte scharf, rechts dünn und nasal"],
        levelA: ["Laut", "Wie laut dieser Ton ist"], levelB: ["Laut", "Wie laut dieser Ton ist"], levelC: ["Laut", "Wie laut dieser Ton ist"],
        noise: ["Rauschen", "Wind und Luft dazu"], sweep: ["Schub B", "Die Filter-Hüllkurve zieht Ton B hoch. Mit Sync schreit es"],
        cross: ["FM", "Ton A verbiegt B und C. Glockig, metallisch, wild"], ring: ["Glocke", "Ton A mal Ton B: klirrende Glockentöne"],
        cutoff: ["Hell", "Links dunkel, rechts hell. Der wichtigste Regler"], resonance: ["Resonanz", "Betont die Kante, ganz rechts pfeift es"],
        drive: ["Druck", "Macht dichter und dreckiger"], character: ["Flanke", "Links steil und dunkel, rechts sanft und offen"],
        feedback: ["Rückkopplung", "Der Ausgang läuft nochmal rein: erst mehr Bauch, dann wild"],
        highPass: ["Bass weg", "Nimmt unten weg, damit Platz für den Bass bleibt"], filterEnvelope: ["Bewegung", "Wie weit die Hüllkurve das Filter öffnet"],
        filterKeys: ["Tasten", "Hohe Noten klingen heller"], filterVelocity: ["Anschlag", "Kräftig gespielt klingt heller"],
        attack: ["Anstieg", "Links sofort da, rechts schwillt es langsam an"], decay: ["Abfall", "Wie schnell es nach dem Anfang zurückgeht"],
        sustain: ["Halten", "Wie viel bleibt, solange du drückst"], release: ["Ausklang", "Wie lange es nach dem Loslassen klingt"],
        filterAttack: ["Anstieg", "Wie langsam das Filter aufgeht"], filterDecay: ["Abfall", "Wie schnell es wieder zugeht"],
        filterSustain: ["Halten", "Wie offen es bleibt, solange du drückst"], filterRelease: ["Ausklang", "Wie langsam es nach dem Loslassen zugeht"],
        velocity: ["Anschlag", "Wie viel lauter kräftiges Spielen ist"],
        lfoARate: ["Tempo", "Wie schnell er schwingt"], lfoADelay: ["Später", "Fängt erst nach so vielen Sekunden richtig an"],
        lfoAPitch: ["Vibrato", "Der Ton zittert, wie beim Singen"], lfoAShapes: ["Form", "Bewegt die Form der Töne, klingt lebendig"],
        lfoBRate: ["Tempo", "Wie schnell er schwingt, wenn der Takt auf Frei steht"], lfoBFilter: ["Hell", "Das Filter geht auf und zu: Wah-Wah"],
        lfoBVolume: ["Laut", "Lauter und leiser im Wechsel"],
        arpeggioOctaves: ["Oktaven", "Über wie viele Oktaven er läuft"], arpeggioLength: ["Länge", "Links kurz getupft, rechts verbunden"],
        unison: ["Doppeln", "Bis zu vier Stimmen pro Ton. Fetter, braucht mehr Rechenleistung"], detune: ["Reibung", "Verstimmt die doppelten Stimmen"],
        width: ["Breite", "Verteilt die Stimmen links und rechts"], glide: ["Gleiten", "Der Ton rutscht zum nächsten"],
        drift: ["Eigenleben", "Jeder Ton ein bisschen anders, wie bei alten Geräten"],
        chorus: ["Chor", "Macht breit und weich"], chorusRate: ["Tempo", "Wie schnell der Chor schwebt"],
        phaser: ["Phaser", "Zieht ein Rauschen durch den Klang, wie ein Düsenjet"], phaserRate: ["Tempo", "Wie schnell der Phaser wandert"],
        echo: ["Echo", "Wiederholt im Takt"], echoFeedback: ["Wie oft", "Wie viele Wiederholungen kommen"],
        hall: ["Hall", "Gibt Raum"], hallSize: ["Größe", "Vom Zimmer bis zur Kathedrale"], volume: ["Lautstärke", "Wie laut das ganze Instrument ist"]
    }

    /** some change their meaning with the kind of oscillator */
    const single = (shape: Info, first: string, second: string, third: string): Readonly<Record<string, Info>> => ({
        shapeA: shape, levelA: [first, `Wie laut „${first}“ ist`], levelB: [second, `Wie laut „${second}“ ist`], levelC: [third, `Wie laut „${third}“ ist`]
    })
    export const OscillatorKnobs: ReadonlyArray<Readonly<Record<string, Info>>> = [
        {},
        single(["Breite", "Links voll, rechts dünn und nasal"], "Säge", "Puls", "Unterton"),
        single(["Streuung", "Von eng zusammen bis riesig breit"], "Schwarm", "Unterton", "Oben")
    ]
    export const Blend: Info = ["Tief-Hoch", "Links tiefe Töne, Mitte hohl, rechts nur hohe"]

    const one = (title: string): ReadonlyArray<Block> => [
        {title, knobs: ["octaveA", "tuneA", "shapeA"]}, {title: "Mischen", knobs: ["levelA", "levelB", "levelC", "noise"]}
    ]
    export const Blocks: ReadonlyArray<ReadonlyArray<Block>> = [
        [
            ...["A", "B", "C"].map((name): Block => ({title: `Ton ${name}`, knobs: [`octave${name}`, `tune${name}`, `shape${name}`, `level${name}`]})),
            {title: "Extras", knobs: ["noise", "sweep", "cross", "ring"]}
        ],
        one("Der Ton"),
        one("Der Schwarm")
    ]

    /** the few that matter most, each with what its ends are */
    export const Play: ReadonlyArray<readonly [path: string, label: string, low: string, high: string]> = [
        ["cutoff", "Helligkeit", "dunkel", "hell"], ["resonance", "Schärfe", "glatt", "pfeift"], ["drive", "Druck", "sauber", "dreckig"],
        ["attack", "Anfang", "sofort", "langsam"], ["release", "Ausklang", "kurz", "lang"], ["chorus", "Breite", "schmal", "breit"],
        ["echo", "Echo", "aus", "viel"], ["hall", "Raum", "nah", "weit"]
    ]
    /** on the device itself */
    export const Strip: ReadonlyArray<string> = [
        "cutoff", "resonance", "drive", "filterEnvelope", "glide", "drift", "volume", "attack", "decay", "sustain", "release", "chorus", "echo", "hall"
    ]
}
