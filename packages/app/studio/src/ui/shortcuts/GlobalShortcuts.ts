import {Key, Shortcut, ShortcutDefinitions, ShortcutValidator} from "@opendaw/lib-dom"
import {CommonShortcuts} from "@/ui/shortcuts/CommonShortcuts"

const shift = true
const ctrl = true
const alt = true

export const GlobalShortcutsFactory = ShortcutValidator.validate({
    "group-tracks": {
        shortcut: Shortcut.of(Key.KeyG, {ctrl}),
        description: "Create a group bus from the selected tracks"
    },
    "ungroup-tracks": {
        shortcut: Shortcut.of(Key.KeyG, {ctrl, shift}),
        description: "Remove the selected group buses (keep tracks)"
    },
    "select-previous-track": {
        shortcut: Shortcut.of(Key.ArrowUp),
        description: "Select the track above"
    },
    "select-next-track": {
        shortcut: Shortcut.of(Key.ArrowDown),
        description: "Select the track below"
    },
    "project-undo": {
        shortcut: Shortcut.of(Key.KeyZ, {ctrl}),
        description: "Undo last action"
    },
    "project-redo": {
        shortcut: Shortcut.of(Key.KeyZ, {ctrl, shift}),
        description: "Redo last action"
    },
    "project-open": {
        shortcut: Shortcut.of(Key.KeyO, {ctrl}),
        description: "Open project from local storage"
    },
    "project-save": {
        shortcut: Shortcut.of(Key.KeyS, {ctrl}),
        description: "Save project to local storage"
    },
    "project-save-as": {
        shortcut: Shortcut.of(Key.KeyS, {ctrl, shift}),
        description: "Save project as new file"
    },
    ...CommonShortcuts.Position,
    "toggle-playback": {
        shortcut: Shortcut.of(Key.Space),
        description: "Start or pause playback"
    },
    "stop-playback": {
        shortcut: Shortcut.of(Key.Period),
        description: "Stop playback"
    },
    "start-recording": {
        shortcut: Shortcut.of(Key.KeyR),
        description: "Start recording"
    },
    "restart-recording": {
        shortcut: Shortcut.of(Key.KeyR, {ctrl}),
        description: "Restart recording (deletes recordings and starts over)"
    },
    "start-recording-direct": {
        shortcut: Shortcut.of(Key.KeyR, {shift}),
        description: "Start recording without count-in"
    },
    "toggle-software-keyboard": {
        shortcut: Shortcut.of(Key.KeyK, {ctrl}),
        description: "Show or hide software keyboard"
    },
    "toggle-studio-recording": {
        shortcut: Shortcut.of(Key.KeyE, {ctrl, shift}),
        description: "Start or stop the studio recording"
    },
    "toggle-device-panel": {
        shortcut: Shortcut.of(Key.KeyD, {shift}),
        description: "Show or hide device panel"
    },
    "toggle-content-editor-panel": {
        shortcut: Shortcut.of(Key.KeyE, {shift}),
        description: "Show or hide content editor"
    },
    "toggle-browser-panel": {
        shortcut: Shortcut.of(Key.KeyB, {shift}),
        description: "Show or hide browser panel"
    },
    "toggle-tempo-track": {
        shortcut: Shortcut.of(Key.KeyT, {shift}),
        description: "Show or hide tempo track"
    },
    "toggle-markers-track": {
        shortcut: Shortcut.of(Key.KeyM, {shift}),
        description: "Show or hide markers track"
    },
    "toggle-signature-track": {
        shortcut: Shortcut.of(Key.KeyS, {shift}),
        description: "Show or hide signature track"
    },
    "toggle-key-track": {
        shortcut: Shortcut.of(Key.KeyK, {shift}),
        description: "Show or hide key track"
    },
    "toggle-chord-track": {
        shortcut: Shortcut.of(Key.KeyC, {shift}),
        description: "Show or hide chord track"
    },
    "toggle-clips": {
        shortcut: Shortcut.of(Key.KeyG, {shift}),
        description: "Show or hide clips"
    },
    "tool-pointer": {
        shortcut: Shortcut.of(Key.KeyV),
        description: "Timeline pointer tool"
    },
    "tool-time-selection": {
        shortcut: Shortcut.of(Key.KeyT),
        description: "Timeline time selection tool"
    },
    "toggle-follow-cursor": {
        shortcut: Shortcut.of(Key.KeyF, {shift}),
        description: "Toggle follow playhead"
    },
    "toggle-metronome": {
        shortcut: Shortcut.of(Key.KeyM, {ctrl}),
        description: "Toggle metronome"
    },
    "toggle-loop": {
        shortcut: Shortcut.of(Key.KeyL, {shift}),
        description: "Toggle loop mode"
    },
    "toggle-mute": {
        shortcut: Shortcut.of(Key.KeyM),
        description: "Toggle mute of the edited audio unit"
    },
    "toggle-solo": {
        shortcut: Shortcut.of(Key.KeyS),
        description: "Toggle solo of the edited audio unit"
    },
    "add-instrument": {
        shortcut: Shortcut.of(Key.KeyI, {shift}),
        description: "Add an instrument track"
    },
    "add-audio-track": {
        shortcut: Shortcut.of(Key.KeyA, {shift}),
        description: "Add an audio track"
    },
    "copy-device": {
        shortcut: Shortcut.of(Key.KeyD, {ctrl}),
        description: "Duplicate selected device"
    },
    "workspace-next-screen": {
        shortcut: Shortcut.of(Key.Tab),
        description: "Switch to next screen"
    },
    "workspace-prev-screen": {
        shortcut: Shortcut.of(Key.Tab, {shift}),
        description: "Switch to previous screen"
    },
    "workspace-screen-dashboard": {
        shortcut: Shortcut.of(Key.Digit0, {shift}),
        description: "Go to dashboard"
    },
    "workspace-screen-default": {
        shortcut: Shortcut.of(Key.Digit1, {shift}),
        description: "Go to arrangement view"
    },
    "workspace-screen-mixer": {
        shortcut: Shortcut.of(Key.Digit2, {shift}),
        description: "Go to mixer view"
    },
    "workspace-screen-modulation": {
        shortcut: Shortcut.of(Key.Digit3, {shift}),
        description: "Go to modulation view"
    },
    "workspace-screen-piano": {
        shortcut: Shortcut.of(Key.Digit4, {shift}),
        description: "Go to piano roll"
    },
    "workspace-screen-project": {
        shortcut: Shortcut.of(Key.Digit5, {shift}),
        description: "Go to project settings"
    },
    "workspace-screen-shadertoy": {
        shortcut: Shortcut.of(Key.Digit6, {shift}),
        description: "Go to shader visualizer"
    },
    "workspace-screen-tap": {
        shortcut: Shortcut.of(Key.Digit7, {shift}),
        description: "Go to tap tempo"
    },
    "capture-midi": {
        shortcut: Shortcut.of(Key.KeyM, {ctrl, shift}),
        description: "Commit captured MIDI notes"
    },
    "show-preferences": {
        shortcut: Shortcut.of(Key.Comma, {ctrl}),
        description: "Open preferences"
    },
    "open-spotlight": {
        shortcut: Shortcut.of(Key.Enter, {shift}),
        description: "Open or close the spotlight"
    },
    "open-spotlight-alt": {
        shortcut: Shortcut.of(Key.KeyF, {ctrl}),
        description: "Open or close the spotlight"
    },
    "call-toggle-mic": {
        shortcut: Shortcut.of(Key.KeyM, {shift, alt}),
        description: "Mute or unmute the microphone in a room call"
    },
    "call-toggle-camera": {
        shortcut: Shortcut.of(Key.KeyV, {shift, alt}),
        description: "Turn the camera on or off in a room call"
    },
    "call-toggle-hand": {
        shortcut: Shortcut.of(Key.KeyH, {shift, alt}),
        description: "Raise or lower your hand in a room call"
    }
})

export const GlobalShortcuts = ShortcutDefinitions.copy(GlobalShortcutsFactory)