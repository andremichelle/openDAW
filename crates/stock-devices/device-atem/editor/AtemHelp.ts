import {int} from "@opendaw/lib-std"
import {AtemNames} from "./AtemNames"

export namespace AtemHelp {
    const Stiffness: ReadonlyArray<string> = [
        "Jet Length: how far the air jet travels to the edge. Short jets sound bright and jump up easily, long jets sound soft",
        "Stiffness of the reed: a soft reed sounds full and buzzy, a stiff reed sounds pure and needs more breath",
        "Lip tension: tunes the lips slightly against the tube, which changes how brassy it sounds",
        "Stiffness of the double reed: a soft reed sounds full and buzzy, a stiff reed sounds pure and needs more breath",
        "Stiffness of the free reed: a soft reed sounds full and buzzy, a stiff reed sounds pure and needs more breath",
        "Jet Length: how far the air jet travels across the hole. Short is bright, long is soft and hollow",
        "Jet Length: how far the air travels along the rim. Short is clear, long is breathy and dark",
        "Lip tension: tunes the lips slightly against the tube, which changes the buzz"
    ]

    const Texts: Readonly<Record<string, string>> = {
        mouthpiece: "What sets the air vibrating: a flute jet, a single or double reed, a free reed, lips, a vessel's hole, an end-blown rim or a didgeridoo",
        breath: "How hard you blow, live while a note sounds. Too little and the note doesn't speak, more is louder and brighter",
        overblow: "Pushes the tube to a higher register. Lips step up partials, reeds open their register vent above the middle, jets jump an octave",
        noise: "Breath noise: the air you hear around the tone",
        velocity: "How much key velocity changes breath and accent",
        attack: "How fast the breath starts",
        release: "How fast the breath stops after the key is released",
        voicing: "Mono plays one note at a time like a real player, a new note while one is held glides to it without a new attack. Poly plays up to six notes",
        glide: "Legato glide time in Mono, from one held note to the next",
        detune: "Gives every note its own small offset and a slow drift, the way a real player is never exactly in tune",
        bore: "The shape of the tube. Cylindrical is a clarinet or trumpet, Conical a saxophone, oboe or horn, Hybrid opens into a cone near the end, Flared widens all along. Jets choose Open or Stopped",
        position: "Taper: shapes the cone, how far its tip sits from the mouthpiece. Only with a conical bore",
        diameter: "How wide the tube is for its length: narrow is bright, thin and reedy, wide is round, dark and fluty",
        loss: "The energy the tube loses. Low rings long and bright, high sounds dull and soft",
        holes: "Opens the tone holes: closed sounds dark, open lets the high partials out",
        bell: "Size of the bell: small sounds round, large sounds bright and brassy",
        vibrato: "Depth of the vibrato",
        vibratoType: "Where the vibrato comes from. Middle: the mouthpiece's natural mix. Left: the jaw, pitch only. Right: the diaphragm, breath and loudness only",
        rate: "Speed of the vibrato",
        delay: "How long a note is held before the vibrato fades in",
        articulation: "Tonguing at each note start: soft, normal or hard, or double and triple tonguing that repeat a held note",
        curve: "Velocity curve: below the middle soft keys play louder, above it you need to hit harder",
        scoop: "Each note starts up to two semitones below and slides up into pitch",
        fall: "The pitch falls away, up to an octave, after a note is released",
        clicks: "Key clicks and pad thumps at each note start",
        shade: "Half-covering the end or the holes: bends the note down up to a quarter tone and darkens it",
        growl: "Singing into the instrument while blowing: a rough subharmonic buzz",
        mute: "Brass mute: Straight is thin and bright, Cup soft and muted, Harmon nasal, Wah opens and closes with the Wah knob. Lips only",
        flutter: "Flutter tongue: a fast rolled R in the breath",
        wah: "Hand position of the Harmon and Wah mutes, closed to open",
        tuning: "The scale the notes follow: equal temperament, just, Pythagorean, shruti or maqam and Turkish tunings, around the Root",
        root: "Root of the tuning and the key a bugle plays its harmonics in",
        bugle: "A valveless bugle: every key snaps to the nearest natural harmonic of the root. Lips only",
        harmonic: "Partial: which overtone of the lip-blown tube sounds at the played pitch. Low is dark and loose, high is bright and tight",
        drone: "Level of the drone pipes that sound while notes are held",
        droneNote: "Pitch of the drone",
        droneInterval: "Drone pipes: one pipe, root and fifth, or root and the octave below",
        formant: "Didgeridoo mouth shape: low is a dark oo, high a bright ee",
        width: "Stereo width of the air and of the poly notes",
        volume: "Output volume"
    }

    export const of = (path: string, mouthpiece: int): string => path === "stiffness"
        ? Stiffness[mouthpiece] ?? Stiffness[0]
        : path === "bore" && mouthpiece === AtemNames.Vessel ? "A vessel has no tube to shape, only its body" : Texts[path] ?? ""
}
