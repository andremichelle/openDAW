import {IconSymbol} from "@opendaw/studio-enums"

export type ManualPageEntry = {
    type: "page"
    label: string
    path: string
    icon?: IconSymbol
    separatorBefore?: boolean
}

export type ManualFolderEntry = {
    type: "folder"
    label: string
    icon?: IconSymbol
    files: ReadonlyArray<Manual>
    separatorBefore?: boolean
}

export type Manual = ManualPageEntry | ManualFolderEntry

export const isManualsIndex = (path: string): boolean => path === "/manuals" || path === "/manuals/"

export const manualsMarkdownHref = (path: string): string =>
    isManualsIndex(path) ? "/manuals/index.md" : `${path}.md`

export const collectManualPages = (manuals: ReadonlyArray<Manual> = Manuals): ReadonlyArray<ManualPageEntry> =>
    manuals.flatMap(manual => manual.type === "page" ? [manual] : collectManualPages(manual.files))

export const Manuals: ReadonlyArray<Manual> = [
    {
        type: "folder",
        label: "General",
        files: [
            {type: "page", label: "Introduction", path: "/manuals/"},
            {type: "page", label: "AI", path: "/manuals/ai"},
            {type: "page", label: "Audio Bus", path: "/manuals/audio-bus"},
            {type: "page", label: "Automation", path: "/manuals/automation"},
            {type: "page", label: "Browser Support", path: "/manuals/browser-support"},
            {type: "page", label: "Capture MIDI", path: "/manuals/capture-midi"},
            {type: "page", label: "Cloud Backup", path: "/manuals/cloud-backup"},
            {type: "page", label: "Community Presets", path: "/manuals/community-presets"},
            {type: "page", label: "Community Scripts", path: "/manuals/community-scripts"},
            {type: "page", label: "Community WebCLAPs", path: "/manuals/community-webclaps"},
            {type: "page", label: "Connect AI Agent", path: "/manuals/connect-ai-agent"},
            {type: "page", label: "Connect MIDI Device", path: "/manuals/connect-midi-device"},
            {type: "page", label: "Create a WebCLAP with AI", path: "/manuals/create-webclap-with-ai"},
            {type: "page", label: "Custom Server", path: "/manuals/custom-server"},
            {type: "page", label: "Delay Compensation", path: "/manuals/delay-compensation"},
            {type: "page", label: "Device Browser", path: "/manuals/device-browser"},
            {type: "page", label: "Education", path: "/manuals/education"},
            {type: "page", label: "Firefox MIDI", path: "/manuals/firefox-midi"},
            {type: "page", label: "Freeze AudioUnit", path: "/manuals/freeze-audiounit"},
            {type: "page", label: "Grooves", path: "/manuals/grooves"},
            {type: "page", label: "Group Bus", path: "/manuals/group-bus"},
            {type: "page", label: "Key & Chords", path: "/manuals/key-and-chords"},
            {type: "page", label: "Keyboard Shortcuts", path: "/manuals/keyboard-shortcuts"},
            {type: "page", label: "Latency", path: "/manuals/latency"},
            {type: "page", label: "Latency Calibration", path: "/manuals/latency-calibration"},
            {type: "page", label: "Live Rooms", path: "/manuals/live-rooms"},
            {type: "page", label: "Mixer", path: "/manuals/mixer"},
            {type: "page", label: "Mastering", path: "/manuals/mastering"},
            {type: "page", label: "Modulation", path: "/manuals/modulation"},
            {type: "page", label: "Nextcloud", path: "/manuals/nextcloud"},
            {type: "page", label: "Note Editor", path: "/manuals/note-editor"},
            {type: "page", label: "Open Source", path: "/manuals/open-source"},
            {type: "page", label: "openDAW Plugins", path: "/manuals/opendaw-plugins"},
            {type: "page", label: "Permissions", path: "/manuals/permissions"},
            {type: "page", label: "Presets", path: "/manuals/presets"},
            {type: "page", label: "Private File System", path: "/manuals/private-file-system"},
            {type: "page", label: "Project Management", path: "/manuals/project-management"},
            {type: "page", label: "Recording", path: "/manuals/recording"},
            {type: "page", label: "Script Editor", path: "/manuals/script-editor"},
            {type: "page", label: "Shadertoy", path: "/manuals/shadertoy"},
            {type: "page", label: "Spotlight", path: "/manuals/spotlight"},
            {type: "page", label: "Stage Website", path: "/manuals/stage-website"},
            {type: "page", label: "Time Selection", path: "/manuals/time-selection"}
        ]
    },
    {
        type: "folder",
        label: "Devices",
        files: [
            {
                type: "folder",
                label: "Audio FX",
                files: [
                    {type: "page", label: "Autotune", path: "/manuals/devices/audio/autotune", icon: IconSymbol.Note},
                    {type: "page", label: "Compressor", path: "/manuals/devices/audio/compressor", icon: IconSymbol.Compressor},
                    {type: "page", label: "Convolver", path: "/manuals/devices/audio/convolver", icon: IconSymbol.Convolver},
                    {type: "page", label: "Corrode", path: "/manuals/devices/audio/corrode", icon: IconSymbol.Noise},
                    {type: "page", label: "Crusher", path: "/manuals/devices/audio/crusher", icon: IconSymbol.Bug},
                    {type: "page", label: "Dattorro Reverb", path: "/manuals/devices/audio/dattorro-reverb", icon: IconSymbol.Dattorro},
                    {type: "page", label: "Delay", path: "/manuals/devices/audio/delay", icon: IconSymbol.Time},
                    {type: "page", label: "Fold", path: "/manuals/devices/audio/fold", icon: IconSymbol.Fold},
                    {type: "page", label: "Free Reverb", path: "/manuals/devices/audio/reverb", icon: IconSymbol.Cube},
                    {type: "page", label: "Frequency Split", path: "/manuals/devices/audio/frequency-split", icon: IconSymbol.Charts},
                    {type: "page", label: "FX Bundler", path: "/manuals/devices/audio/fx-bundler", icon: IconSymbol.Chain},
                    {type: "page", label: "FX Composite", path: "/manuals/devices/audio/effect-composite", icon: IconSymbol.Stack},
                    {type: "page", label: "Gate", path: "/manuals/devices/audio/gate", icon: IconSymbol.Gate},
                    {type: "page", label: "Maximizer", path: "/manuals/devices/audio/maximizer", icon: IconSymbol.Volume},
                    {type: "page", label: "Mid/Side Split", path: "/manuals/devices/audio/mid-side-composite", icon: IconSymbol.MidSideSplit},
                    {type: "page", label: "Revamp", path: "/manuals/devices/audio/revamp", icon: IconSymbol.EQ},
                    {type: "page", label: "Stereo Split", path: "/manuals/devices/audio/stereo-composite", icon: IconSymbol.StereoSplit},
                    {type: "page", label: "Stereo Tool", path: "/manuals/devices/audio/stereotool", icon: IconSymbol.Stereo},
                    {type: "page", label: "Tidal", path: "/manuals/devices/audio/tidal", icon: IconSymbol.Tidal},
                    {type: "page", label: "Tuner", path: "/manuals/devices/audio/tuner", icon: IconSymbol.Note},
                    {type: "page", label: "Tone3000", path: "/manuals/devices/audio/neural-amp", icon: IconSymbol.Tone3000},
                    {type: "page", label: "Vocoder", path: "/manuals/devices/audio/vocoder", icon: IconSymbol.Vocoder},
                    {type: "page", label: "Waveshaper", path: "/manuals/devices/audio/waveshaper", icon: IconSymbol.Curve},
                    {type: "page", label: "Werkstatt", path: "/manuals/devices/audio/werkstatt", icon: IconSymbol.Code},
                    {type: "page", label: "WebCLAP", path: "/manuals/devices/audio/wclap", icon: IconSymbol.WebClap},
                    {type: "page", label: "Sink", path: "/manuals/devices/audio/sink", icon: IconSymbol.AudioBus}
                ]
            },
            {
                type: "folder",
                label: "Instruments",
                files: [
                    {type: "page", label: "Audio Track", path: "/manuals/devices/instruments/tape", icon: IconSymbol.Tape},
                    {type: "page", label: "Bernstein", path: "/manuals/devices/instruments/bernstein", icon: IconSymbol.Piano},
                    {type: "page", label: "Apparat", path: "/manuals/devices/instruments/apparat", icon: IconSymbol.Code},
                    {type: "page", label: "Cubed", path: "/manuals/devices/instruments/cubed", icon: IconSymbol.Cube},
                    {type: "page", label: "Composite", path: "/manuals/devices/instruments/composite", icon: IconSymbol.Stack},
                    {type: "page", label: "Guitar", path: "/manuals/devices/instruments/guitar", icon: IconSymbol.Guitar},
                    {type: "page", label: "Kessel", path: "/manuals/devices/instruments/kessel", icon: IconSymbol.DrumSet},
                    {type: "page", label: "Murmel", path: "/manuals/devices/instruments/murmel", icon: IconSymbol.Piano},
                    {type: "page", label: "Klangkreis", path: "/manuals/devices/instruments/klangkreis", icon: IconSymbol.Bell},
                    {type: "page", label: "Didgeridoo", path: "/manuals/devices/instruments/didgeridoo", icon: IconSymbol.Tubular},
                    {type: "page", label: "Obertongesang", path: "/manuals/devices/instruments/obertongesang", icon: IconSymbol.Vocoder},
                    {type: "page", label: "Knarz", path: "/manuals/devices/instruments/knarz", icon: IconSymbol.Sawtooth},
                    {type: "page", label: "Korpus", path: "/manuals/devices/instruments/korpus", icon: IconSymbol.DrumSet},
                    {type: "page", label: "MIDIOutput", path: "/manuals/devices/instruments/midioutput", icon: IconSymbol.Midi},
                    {type: "page", label: "Wumms", path: "/manuals/devices/instruments/wumms", icon: IconSymbol.DrumSet},
                    {type: "page", label: "Zappel", path: "/manuals/devices/instruments/zappel", icon: IconSymbol.DrumSet},
                    {type: "page", label: "Nano", path: "/manuals/devices/instruments/nano", icon: IconSymbol.NanoWave},
                    {type: "page", label: "Neon", path: "/manuals/devices/instruments/neon", icon: IconSymbol.Neon},
                    {type: "page", label: "Tubular", path: "/manuals/devices/instruments/tubular", icon: IconSymbol.Tubular},
                    {type: "page", label: "Surgeon", path: "/manuals/devices/instruments/surgeon", icon: IconSymbol.Surgeon},
                    {type: "page", label: "openDrum Kick", path: "/manuals/devices/instruments/opendrum-kick", icon: IconSymbol.OpenDrum},
                    {type: "page", label: "openDrum Perc", path: "/manuals/devices/instruments/opendrum-perc", icon: IconSymbol.OpenDrum},
                    {type: "page", label: "openDrum Bell", path: "/manuals/devices/instruments/opendrum-bell", icon: IconSymbol.OpenDrum},
                    {type: "page", label: "openDrum Cymbal", path: "/manuals/devices/instruments/opendrum-cymbal", icon: IconSymbol.OpenDrum},
                    {type: "page", label: "openDrum Shaker", path: "/manuals/devices/instruments/opendrum-shaker", icon: IconSymbol.OpenDrum},
                    {type: "page", label: "openDrum Hat", path: "/manuals/devices/instruments/opendrum-hat", icon: IconSymbol.OpenDrum},
                    {type: "page", label: "openDrum Rim", path: "/manuals/devices/instruments/opendrum-rim", icon: IconSymbol.OpenDrum},
                    {type: "page", label: "openDrum Tom", path: "/manuals/devices/instruments/opendrum-tom", icon: IconSymbol.OpenDrum},
                    {type: "page", label: "openDrum Clap", path: "/manuals/devices/instruments/opendrum-clap", icon: IconSymbol.OpenDrum},
                    {type: "page", label: "openDrum Snare", path: "/manuals/devices/instruments/opendrum-snare", icon: IconSymbol.OpenDrum},
                    {type: "page", label: "Playfield", path: "/manuals/devices/instruments/playfield", icon: IconSymbol.Playfield},
                    {type: "page", label: "Sampler", path: "/manuals/devices/instruments/sampler", icon: IconSymbol.Waveform},
                    {type: "page", label: "Schnipsel", path: "/manuals/devices/instruments/schnipsel", icon: IconSymbol.DrumSet},
                    {type: "page", label: "Soundfont", path: "/manuals/devices/instruments/soundfont", icon: IconSymbol.SoundFont},
                    {type: "page", label: "Vaporisateur", path: "/manuals/devices/instruments/vaporisateur", icon: IconSymbol.Vaporisateur},
                    {type: "page", label: "WebCLAP", path: "/manuals/devices/audio/wclap", icon: IconSymbol.WebClap}
                ]
            },
            {
                type: "folder",
                label: "MIDI FX",
                files: [
                    {type: "page", label: "Arpeggio", path: "/manuals/devices/midi/arpeggio", icon: IconSymbol.Stack},
                    {type: "page", label: "Chord Keys", path: "/manuals/devices/midi/chord-keys", icon: IconSymbol.Piano},
                    {type: "page", label: "Euclid", path: "/manuals/devices/midi/euclid", icon: IconSymbol.Random},
                    {type: "page", label: "Filter", path: "/manuals/devices/midi/note-filter", icon: IconSymbol.Piano},
                    {type: "page", label: "FX Bundler", path: "/manuals/devices/audio/fx-bundler", icon: IconSymbol.Chain},
                    {type: "page", label: "Pitch", path: "/manuals/devices/midi/pitch", icon: IconSymbol.Note},
                    {type: "page", label: "Scale Matrix", path: "/manuals/devices/midi/scale-matrix", icon: IconSymbol.Piano},
                    {type: "page", label: "Spielwerk", path: "/manuals/devices/midi/spielwerk", icon: IconSymbol.Code},
                    {type: "page", label: "Velocity", path: "/manuals/devices/midi/velocity", icon: IconSymbol.Velocity},
                    {type: "page", label: "Zeitgeist", path: "/manuals/devices/midi/zeitgeist", icon: IconSymbol.Zeitgeist}
                ]
            }
        ]
    },
    {
        type: "folder",
        label: "Developer",
        files: [
            {type: "page", label: "Tech Stack", path: "/manuals/tech-stack"}
        ]
    }
]
