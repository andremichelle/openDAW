/** what the knobs and choices are called, some change their meaning with the model */
export namespace BernsteinLabels {
    type Knob = readonly [path: string, label: string]
    export type Block = { readonly title: string, readonly knobs: ReadonlyArray<Knob> }

    export const Oscillators: ReadonlyArray<string> = ["Trio", "Puls", "Schwarm"]
    export const Filters: ReadonlyArray<string> = ["Leiter", "Samt", "Biss", "Welle"]
    export const Voicings: ReadonlyArray<string> = ["Eine", "Viele"]
    export const LfoShapes: ReadonlyArray<string> = ["Sinus", "Dreieck", "Säge", "Eckig", "Zufall"]
    export const EchoTimes: ReadonlyArray<string> = ["1/16", "1/8 T", "1/8", "1/4 T", "1/8 .", "1/4", "1/4 .", "1/2"]

    const Noise: Knob = ["noise", "Rauschen"]
    const single = (title: string, shape: string, levels: readonly [string, string, string]): ReadonlyArray<Block> => [
        {title, knobs: [["octaveA", "Oktave"], ["tuneA", "Ton"], ["shapeA", shape]]},
        {title: "Mischung", knobs: [["levelA", levels[0]], ["levelB", levels[1]], ["levelC", levels[2]], Noise]}
    ]

    /** the blocks of knobs of each oscillator model */
    export const Blocks: ReadonlyArray<ReadonlyArray<Block>> = [
        [
            ...["A", "B", "C"].map((name): Block => ({
                title: `Ton ${name}`,
                knobs: [[`octave${name}`, "Oktave"], [`tune${name}`, "Ton"], [`shape${name}`, "Form"], [`level${name}`, "Pegel"]]
            })),
            {title: "Dazu", knobs: [Noise, ["sweep", "Schub B"]]}
        ],
        single("Ein Ton", "Breite", ["Säge", "Puls", "Unterton"]),
        single("Sieben Sägen", "Streuung", ["Schwarm", "Unterton", "Oben"])
    ]

    /** what "character" does in each filter */
    export const Characters: ReadonlyArray<string> = ["Flanke", "Flanke", "Tief-Hoch", "Tief-Hoch"]

    export const Voices: ReadonlyArray<Knob> = [
        ["unison", "Doppeln"], ["detune", "Reibung"], ["width", "Breite"], ["glide", "Gleiten"], ["drift", "Eigenleben"], ["velocity", "Anschlag"]
    ]
    export const Effects: ReadonlyArray<Knob> = [
        ["chorus", "Chor"], ["chorusRate", "Tempo"], ["echo", "Echo"], ["echoFeedback", "Wieder"], ["hall", "Hall"], ["hallSize", "Größe"], ["volume", "Lautstärke"]
    ]
    /** the most wanted ones, on the device itself */
    export const Strip: ReadonlyArray<Knob> = [
        ["cutoff", "Filter"], ["resonance", "Resonanz"], ["drive", "Druck"], ["filterEnvelope", "Hüllkurve"], ["glide", "Gleiten"], ["drift", "Eigenleben"], ["volume", "Lautstärke"],
        ["attack", "Anstieg"], ["decay", "Abfall"], ["sustain", "Halten"], ["release", "Ausklang"], ["chorus", "Chor"], ["echo", "Echo"], ["hall", "Hall"]
    ]
}
