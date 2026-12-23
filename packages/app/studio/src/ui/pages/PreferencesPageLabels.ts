import {NestedLabels} from "@/ui/PreferencePanel"
import {
    FpsOptions, OverlappingRegionsBehaviourOptions, RegionStyleOptions, SnapBypassKeyOptions, StudioSettings,
    WclapZoomOptions
} from "@opendaw/studio-core"
import {Browser} from "@opendaw/lib-dom"
import {EngineSettings} from "@opendaw/studio-adapters"
import {ColorSchemes} from "@opendaw/studio-enums"
import {ColorMenu} from "@/ui/timeline/ColorMenu"

export namespace PreferencesPageLabels {
    const RegionColorOptions = ColorMenu.Colors.map(({label, hue}) => ({value: hue, label}))

    export const StudioSettingsLabels: NestedLabels<StudioSettings> = {
        "visibility": {
            label: "Visibility",
            fields: {
                "visible-help-hints": "Visible Help & Hints",
                "enable-history-buttons": "Show Undo/Redo buttons",
                "base-frequency": "Show base frequency",
                "toasts": "Show notifications",
                "show-output-track": "Always show the output track",
                "offer-studio-tour": "Offer the studio tour when a project opens"
            }
        },
        "timeline": {
            label: "Timeline",
            fields: {
                "markers": "Show markers track",
                "tempo": "Show tempo track",
                "signature": "Show signature track",
                "key": "Show key track",
                "chords": "Show chords track",
                "clips": "Show clips",
                "follow-cursor": "Follow cursor",
                "region-style": "Region style"
            }
        },
        "region-colors": {
            label: "Default Region & Clip Colors",
            fields: {
                "audio": "Audio tracks",
                "notes": "Note tracks",
                "automation": "Automation tracks"
            }
        },
        "appearance": {
            label: "Appearance",
            fields: {
                "color-scheme": "Color scheme",
                "clamp-to-60fps": "Limit animations to 60 fps (for slower computers)"
            }
        },
        "time-display": {
            label: "Time Display",
            fields: {
                musical: "Show musical time",
                absolute: "Show absolute time",
                details: "Show details",
                "count-bars-from-zero": "Count bars from zero",
                fps: "Frame rate"
            }
        },
        "engine": {
            label: "Engine",
            fields: {
                "note-audition-while-editing": "Note audition while editing",
                "auto-create-output-maximizer": "Automatically add maximizer to main output",
                "stop-playback-when-overloading": "Stop playback when overloading",
                "latency-warning-threshold": "Latency warning threshold (ms)"
            }
        },
        "pointer": {
            label: "Pointer (Mouse/Touch)",
            fields: {
                "dragging-use-pointer-lock": "Use Pointer Lock at window edges [Chrome only]",
                "modifying-controls-wheel": "Modify controls with mouse wheel",
                "wheel-zoom-speed": "Wheel zoom speed (%)",
                "wheel-scroll-speed": "Wheel scroll speed (%)"
            }
        },
        "editing": {
            label: "Editing",
            fields: {
                "overlapping-regions-behaviour": "Overlapping regions behaviour",
                "show-clipboard-menu": "Show clipboard menu (Cut, Copy, Paste)",
                "snap-bypass-key": "Hold to drag regions without snapping"
            }
        },
        "webclap": {
            label: "WebCLAP",
            fields: {
                "default-zoom": "Default plugin window zoom"
            }
        },
        "device-browser": {
            label: "Device Browser",
            fields: {
                "auto-load-limit": "Auto load up to (MB, 0 loads everything)"
            }
        },
        "debug": {
            label: "Debug",
            fields: {
                "footer-show-fps-meter": "Show FPS meter",
                "show-cpu-stats": "Show CPU stats",
                "footer-show-samples-memory": "Show samples in memory",
                "footer-show-build-infos": "Show Build Information",
                "enable-beta-features": "Enable Experimental Features",
                "enable-debug-menu": "Enable Debug Menu",
                "plugin-editors-in-frames": "Plugin editors in a frame"
            }
        }
    }

    export const StudioSettingsOptions = {
        "region-colors": {
            "audio": RegionColorOptions,
            "notes": RegionColorOptions,
            "automation": RegionColorOptions
        },
        "time-display": {
            fps: FpsOptions.map(value => ({value, label: `${value}`}))
        },
        "timeline": {
            "region-style": RegionStyleOptions.map(value => ({value, label: value === "classic" ? "Classic" : "Modern"}))
        },
        "editing": {
            "overlapping-regions-behaviour": OverlappingRegionsBehaviourOptions.map(value => ({
                value,
                label: value === "clip"
                    ? "Clip existing"
                    : value === "push-existing"
                        ? "Push existing"
                        : "Keep existing"
            })),
            "snap-bypass-key": SnapBypassKeyOptions.map(value => ({
                value, label: value === "shift" ? "Shift" : `${Browser.isMacOS() ? "Cmd" : "Ctrl"} (Ableton style)`
            }))
        },
        "webclap": {
            "default-zoom": WclapZoomOptions.map(value => ({value, label: `${value}%`}))
        }
    }

    export const StudioSettingsDropdowns = {
        "appearance": {
            "color-scheme": ColorSchemes.map(value => ({
                value,
                label: value === "classic" ? "Classic" : value === "modern" ? "Modern" : "High Contrast"
            }))
        }
    }

    export const EngineSettingsLabels: NestedLabels<EngineSettings> = {
        metronome: {
            label: "Metronome",
            fields: {
                enabled: "Enabled",
                beatSubDivision: "Beat subdivision",
                gain: "Volume (dB)",
                monophonic: "Monophonic"
            }
        },
        playback: {
            label: "Playback",
            fields: {
                timestampEnabled: "Start playback from last start position",
                pauseOnLoopDisabled: "Pause on loop end if loop is disabled",
                truncateNotesAtRegionEnd: "Stop notes at region end"
            }
        },
        debug: {
            label: "Debug",
            fields: {
                dspLoadMeasurement: "DSP load measurement"
            }
        },
        recording: {
            label: "Recording",
            fields: {
                countInBars: "Count-in bars",
                allowTakes: "Allow takes",
                automationEnabled: "Record automation",
                olderTakeAction: "Older take action",
                olderTakeScope: "Older take scope",
                inputLatency: "Input latency"
            }
        }
    }

    export const EngineSettingsOptions = {
        metronome: {
            beatSubDivision: EngineSettings.BeatSubDivisionOptions.map(value => ({value, label: `1/${value}`}))
        },
        recording: {
            countInBars: EngineSettings.RecordingCountInBars.map(value => ({value, label: `${value}`})),
            olderTakeAction: EngineSettings.OlderTakeActionOptions.map(value => ({
                value,
                label: value === "disable-track" ? "Disable track" : "Mute region"
            })),
            olderTakeScope: EngineSettings.OlderTakeScopeOptions.map(value => ({
                value,
                label: value === "all" ? "All takes" : value === "previous-only" ? "Previous only" : "None"
            }))
        }
    }
}