import {Tutorial} from "../Tutorial"

export const CMinorStab: Tutorial = {
    name: "A C minor chord stab with Vaporisateur",
    steps: [
        {
            headline: "Add the synth",
            text: "Vaporisateur is the synthesizer that will play the chord.",
            action: {type: "add-instrument", instrument: "Vaporisateur", as: "synth"}
        },
        {
            headline: "Make room for the notes",
            text: "Notes live in a region on the track. A new region is one bar long.",
            action: {type: "create-region", instrument: "synth", bar: 1, as: "chord"}
        },
        {
            headline: "Draw a C minor chord",
            text: "C, D# and G make the chord. All three start in the middle of the first beat, so it lands just off the beat.",
            action: {
                type: "draw-notes", region: "chord", notes: [
                    {pitch: 60, position: 480, duration: 240},
                    {pitch: 63, position: 480, duration: 240},
                    {pitch: 67, position: 480, duration: 240}
                ]
            }
        },
        {
            headline: "Listen",
            text: "The chord is short because each note is only a sixteenth long.",
            action: {type: "play"}
        }
    ],
    closing: "You made a C minor chord stab. The project stays open and is yours."
}
