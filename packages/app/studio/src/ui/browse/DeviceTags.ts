import {Arrays, isDefined} from "@opendaw/lib-std"
import {PluginCatalogue} from "@opendaw/studio-adapters"
import {PresetCategoryKey} from "@/ui/browse/PresetService"
import {PluginInstalls} from "@/ui/plugins/PluginInstalls"

export namespace DeviceTags {
    // the tags of the utilities, a plugin's tags are in its manifest
    const Utilities: Readonly<Record<string, ReadonlyArray<string>>> = {
        InstrumentComposite: ["layer", "utility"],
        MIDIOutput: ["midi", "hardware", "utility"],
        Playfield: ["drums", "sampler"],
        Tape: ["audio", "playback"],
        Wclap: ["plugin"],
        AudioEffectComposite: ["parallel", "routing"],
        StereoComposite: ["stereo", "routing"],
        MidSideComposite: ["stereo", "routing"],
        FrequencySplit: ["multiband", "routing"],
        Sink: ["routing", "utility"],
        Modular: ["modular"]
    }

    export const of = (deviceKey: string): ReadonlyArray<string> =>
        PluginCatalogue.byKey(deviceKey).mapOr(({tags}) => tags, PluginCatalogue.added.find(({id}) => PluginInstalls.deviceKeyOf(id) === deviceKey)?.tags
            ?? Utilities[deviceKey] ?? Arrays.empty())

    export type Tag = { readonly name: string, readonly variants: ReadonlyArray<string> }

    export const List: ReadonlyArray<Tag> = [
        {name: "Synth", variants: ["synth", "synthesizer", "analog", "virtual analog", "fm", "subtractive", "additive", "wavetable", "phase-distortion"]},
        {name: "Drums", variants: ["drum", "drums", "kit", "percussion", "drum-machine", "snare", "cajon", "darbuka"]},
        {name: "Sampler", variants: ["sampler", "sample", "soundfont", "general-midi"]},
        {name: "Keys", variants: ["keys", "piano", "upright", "organ", "pipe-organ"]},
        {name: "Mallets", variants: ["mallets", "xylophone", "vibraphone", "glockenspiel", "balafon", "bells", "chimes"]},
        {name: "Strings", variants: ["strings", "harp", "plucked", "guitar", "strum"]},
        {name: "Wind", variants: ["wind", "flute", "ocarina"]},
        {name: "Bass", variants: ["bass", "acid"]},
        {name: "Physical Modeling", variants: ["physical-modeling", "physical modeling", "physical modelling"]},
        {name: "Granular", variants: ["granular"]},
        {name: "Dynamics", variants: ["dynamics", "compressor", "limiter", "gate", "expander"]},
        {name: "EQ", variants: ["eq", "equalizer", "filter"]},
        {name: "Reverb", variants: ["reverb", "space", "spatial"]},
        {name: "Delay", variants: ["delay", "echo"]},
        {name: "Distortion", variants: ["distortion", "saturation", "wavefolder", "amp", "lo-fi", "lofi", "glitch", "tape"]},
        {name: "Modulation", variants: ["modulation", "chorus", "tremolo", "frequency-shifter"]},
        {name: "Pitch", variants: ["pitch", "transpose", "phase-vocoder"]},
        {name: "Vocal", variants: ["vocal"]},
        {name: "Stereo", variants: ["panning"]},
        {name: "Mastering", variants: ["mastering", "maximizer", "loudness"]},
        {name: "Analyzer", variants: ["analyzer"]},
        {name: "Arpeggiator", variants: ["arpeggiator"]},
        {name: "Groove", variants: ["groove", "shuffle", "timing", "humanize"]},
        {name: "Generative", variants: ["generative", "random", "sequencer"]},
        {name: "Velocity", variants: ["velocity"]},
        {name: "Utility", variants: ["utility", "routing", "parallel", "multiband", "layer"]}
    ]

    export const Untagged = "Untagged"

    const Hidden: Readonly<Record<PresetCategoryKey, ReadonlyArray<string>>> = {
        "instrument": Arrays.empty(),
        "audio-effect": Arrays.empty(),
        "midi-effect": ["Bass"]
    }

    export const isListedIn = (category: PresetCategoryKey, name: string): boolean => !Hidden[category].includes(name)

    export const matches = ({variants}: Tag, tags: ReadonlyArray<string>): boolean =>
        tags.some(tag => variants.includes(tag.toLowerCase()))

    // an empty name is All
    export const accepts = (name: string, tags: ReadonlyArray<string>): boolean => {
        if (name === Untagged) {return !List.some(tag => matches(tag, tags))}
        const tag = List.find(entry => entry.name === name)
        return isDefined(tag) ? matches(tag, tags) : true
    }
}
