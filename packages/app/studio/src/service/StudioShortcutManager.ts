import {
    Arrays,
    EmptyExec,
    isNull,
    JSONValue,
    Objects,
    Option,
    Subscription,
    Terminable,
    tryCatch
} from "@opendaw/lib-std"
import {Devices} from "@opendaw/studio-adapters"
import {ShortcutDefinitions, ShortcutManager} from "@opendaw/lib-dom"
import {GlobalShortcuts, GlobalShortcutsFactory} from "@/ui/shortcuts/GlobalShortcuts"
import {StudioService} from "@/service/StudioService"
import {ScreenRecorder} from "@/service/ScreenRecorder"
import {DefaultWorkspace} from "@/ui/workspace/Default"
import {PanelType} from "@/ui/workspace/PanelType"
import {Workspace} from "@/ui/workspace/Workspace"
import {ContentEditorShortcuts, ContentEditorShortcutsFactory} from "@/ui/shortcuts/ContentEditorShortcuts"
import {DevicePanelShortcuts, DevicePanelShortcutsFactory} from "@/ui/shortcuts/DevicePanelShortcuts"
import {PianoPanelShortcuts, PianoPanelShortcutsFactory} from "@/ui/shortcuts/PianoPanelShortcuts"
import {RegionsShortcuts, RegionsShortcutsFactory} from "@/ui/shortcuts/RegionsShortcuts"
import {NoteEditorShortcuts, NoteEditorShortcutsFactory} from "@/ui/shortcuts/NoteEditorShortcuts"
import {SoftwareMIDIShortcuts, SoftwareMIDIShortcutsFactory} from "@/ui/shortcuts/SoftwareMIDIShortcuts"
import {TrackGrouping} from "@/ui/timeline/tracks/audio-unit/TrackGrouping"
import {ChordTrackShortcuts, ChordTrackShortcutsFactory} from "@/ui/shortcuts/ChordTrackShortcuts"
import {RouteLocation} from "@opendaw/lib-jsx"
import {CreateTrack} from "@/ui/browse/CreateTrackButtons"
import {ShortcutStorage} from "@/service/ShortcutStorage"
import {TimeSelectionShortcuts, TimeSelectionShortcutsFactory} from "@/ui/shortcuts/TimeSelectionShortcuts"
import {PluginShortcuts} from "@/ui/plugins/PluginShortcuts"

export namespace StudioShortcutManager {
    export type ShortcutsMap = Record<string, ShortcutDefinitions>

    const StudioContexts = {
        "global": {factory: GlobalShortcutsFactory, workingDefinition: GlobalShortcuts},
        "regions": {factory: RegionsShortcutsFactory, workingDefinition: RegionsShortcuts},
        "time-selection": {factory: TimeSelectionShortcutsFactory, workingDefinition: TimeSelectionShortcuts},
        "chord-track": {factory: ChordTrackShortcutsFactory, workingDefinition: ChordTrackShortcuts},
        "note-editor": {factory: NoteEditorShortcutsFactory, workingDefinition: NoteEditorShortcuts},
        "content-editor": {factory: ContentEditorShortcutsFactory, workingDefinition: ContentEditorShortcuts},
        "device-panel": {factory: DevicePanelShortcutsFactory, workingDefinition: DevicePanelShortcuts},
        "software-midi": {factory: SoftwareMIDIShortcutsFactory, workingDefinition: SoftwareMIDIShortcuts},
        "piano-panel": {factory: PianoPanelShortcutsFactory, workingDefinition: PianoPanelShortcuts}
    } as const satisfies Record<string, { factory: ShortcutDefinitions, workingDefinition: ShortcutDefinitions }>

    // the studio's shortcuts and those the plugins declare
    export const contexts = (): Readonly<Record<string, PluginShortcuts.Context>> => ({...StudioContexts, ...PluginShortcuts.contexts()})

    export const toJSONString = (source: ShortcutsMap): Option<string> => {
        const contexts: JSONValue = Objects.entries(source).reduce((record, [key, definition]) => {
            record[key] = ShortcutDefinitions.toJSON(definition)
            return record
        }, {} as Record<string, JSONValue>)
        return Option.tryCatch(() => JSON.stringify(contexts))
    }

    export const fromJSONString = (target: ShortcutsMap, source: string): void => {
        const {status, value: stored, error} = tryCatch(() => JSON.parse(source))
        if (status === "success") {
            Objects.entries(target).forEach(([key, definition]) => ShortcutDefinitions.fromJSON(definition, stored[key]))
        } else {
            console.warn(error)
        }
    }

    export const store = (): void => ShortcutStorage.store(contexts(), localStorage)

    export const install = (service: StudioService): Subscription => {
        const {global: gc} = ShortcutManager.get()
        const {engine} = service
        const {
            engine: {preferences: {settings: {metronome}}, isPlaying, isRecording, isCountingIn, position},
            panelLayout,
            timeline: {
                clips: {visible: clipsVisibility},
                followCursor, tool,
                primaryVisibility: {markers, tempo, signature, key: keyTrack, chords: chordTrack},
                snapping
            }
        } = service
        const gs = GlobalShortcuts
        if (ShortcutStorage.load(contexts(), localStorage)) {console.debug("Custom shortcuts loaded.")}
        return Terminable.many(
            gc.register(gs["group-tracks"].shortcut, () => service.runIfProject(TrackGrouping.groupSelectedTracks)),
            gc.register(gs["ungroup-tracks"].shortcut, () => service.runIfProject(TrackGrouping.ungroupSelectedTracks)),
            gc.register(gs["project-undo"].shortcut, () => service.runIfProject(project => project.editing.undo()), {allowRepeat: true}),
            gc.register(gs["project-redo"].shortcut, () => service.runIfProject(project => project.editing.redo()), {allowRepeat: true}),
            gc.register(gs["project-open"].shortcut, async () => await service.browseLocalProjects()),
            gc.register(gs["project-save"].shortcut, async () => await service.projectProfileService.save(), {activeInTextField: true}),
            gc.register(gs["project-save-as"].shortcut, async () => await service.projectProfileService.saveAs(), {activeInTextField: true}),
            gc.register(gs["position-increment"].shortcut, () => {
                if (!isPlaying.getValue()) {
                    const pos = position.getValue()
                    engine.setPosition(snapping.floor(pos) + snapping.value(pos))
                }
            }, {allowRepeat: true}),
            gc.register(gs["position-decrement"].shortcut, () => {
                if (!engine.isPlaying.getValue()) {
                    const pos = position.getValue()
                    engine.setPosition(Math.max(0, snapping.ceil(pos) - snapping.value(pos)))
                }
            }, {allowRepeat: true}),
            gc.register(gs["toggle-playback"].shortcut, () => {
                const {engine} = service
                const isPlaying = engine.isPlaying.getValue()
                if (isPlaying) {engine.stop()} else {engine.play()}
            }),
            gc.register(gs["stop-playback"].shortcut, () => engine.stop(true)),
            gc.register(gs["start-recording"].shortcut, () => {
                if (isCountingIn.getValue()) {
                    engine.stop()
                } else if (isRecording.getValue()) {
                    service.runIfProject(project => project.stopRecording())
                } else {
                    service.runIfProject(project => project.startRecording(true))
                    document.querySelector<HTMLElement>("[data-scope=\"regions\"]")?.focus()
                }
            }),
            gc.register(gs["restart-recording"].shortcut, () => service.runIfProject(project => project.restartRecording())),
            gc.register(gs["start-recording-direct"].shortcut, () => {
                if (isCountingIn.getValue()) {
                    engine.stop()
                } else if (isRecording.getValue()) {
                    service.runIfProject(project => project.stopRecording())
                } else {
                    service.runIfProject(project => project.startRecording(false))
                    document.querySelector<HTMLElement>("[data-scope=\"regions\"]")?.focus()
                }
            }),
            gc.register(gs["capture-midi"].shortcut, () => service.runIfProject(project => project.commitMidiCapture())),
            gc.register(gs["toggle-software-keyboard"].shortcut, () => service.toggleSoftwareKeyboard()),
            gc.register(gs["toggle-studio-recording"].shortcut, () => {
                const {screenRecorder} = service
                if (screenRecorder.recording.getValue()) {
                    screenRecorder.stop()
                    return true
                }
                if (!ScreenRecorder.isSupported()) {return false}
                screenRecorder.start().then(EmptyExec)
                return true
            }),
            gc.register(gs["toggle-device-panel"].shortcut, () => panelLayout.getByType(PanelType.DevicePanel).toggleMinimize()),
            gc.register(gs["toggle-content-editor-panel"].shortcut, () => panelLayout.getByType(PanelType.ContentEditor).toggleMinimize()),
            gc.register(gs["toggle-browser-panel"].shortcut, () => panelLayout.getByType(PanelType.BrowserPanel).toggleMinimize()),
            gc.register(gs["toggle-tempo-track"].shortcut, () => tempo.setValue(!tempo.getValue())),
            gc.register(gs["toggle-markers-track"].shortcut, () => markers.setValue(!markers.getValue())),
            gc.register(gs["toggle-signature-track"].shortcut, () => signature.setValue(!signature.getValue())),
            gc.register(gs["toggle-key-track"].shortcut, () => keyTrack.setValue(!keyTrack.getValue())),
            gc.register(gs["toggle-chord-track"].shortcut, () => chordTrack.setValue(!chordTrack.getValue())),
            gc.register(gs["toggle-clips"].shortcut, () => clipsVisibility.setValue(!clipsVisibility.getValue())),
            gc.register(gs["tool-pointer"].shortcut, () => tool.setValue("pointer")),
            gc.register(gs["tool-time-selection"].shortcut, () => tool.setValue("time-selection")),
            gc.register(gs["toggle-follow-cursor"].shortcut,() => followCursor.setValue(!followCursor.getValue())),
            gc.register(gs["toggle-metronome"].shortcut, () => metronome.enabled = !metronome.enabled),
            gc.register(gs["toggle-loop"].shortcut, () =>
                service.runIfProject(({editing, timelineBox: {loopArea: {enabled}}}) =>
                    editing.modify(() => enabled.setValue(!enabled.getValue())))),
            gc.register(gs["toggle-mute"].shortcut, () => service.runIfProject(
                ({editing, boxAdapters, userEditingManager}) => userEditingManager.audioUnit.get()
                    .ifSome(({box}) => {
                        const {mute} = boxAdapters.adapterFor(box, Devices.isHost).audioUnitBoxAdapter().box
                        editing.modify(() => mute.setValue(!mute.getValue()))
                    }))),
            gc.register(gs["toggle-solo"].shortcut, () => service.runIfProject(
                ({editing, boxAdapters, userEditingManager, rootBoxAdapter}) => userEditingManager.audioUnit.get()
                    .ifSome(({box}) => {
                        const unit = boxAdapters.adapterFor(box, Devices.isHost).audioUnitBoxAdapter()
                        if (unit.isOutput) {return}
                        const solo = !unit.box.solo.getValue()
                        editing.modify(() => {
                            unit.box.solo.setValue(solo)
                            if (solo) {
                                rootBoxAdapter.audioUnits.adapters()
                                    .filter(other => other !== unit)
                                    .forEach(other => other.box.solo.setValue(false))
                            }
                        })
                    }))),
            gc.register(gs["add-instrument"].shortcut, () => {if (service.hasProfile) {CreateTrack.instrument(service)}}),
            gc.register(gs["add-audio-track"].shortcut, () => {if (service.hasProfile) {CreateTrack.audioTrack(service)}}),
            gc.register(gs["copy-device"].shortcut, () => service.runIfProject(TrackGrouping.duplicateSelectedTracks)),
            gc.register(gs["workspace-next-screen"].shortcut, () => {
                    if (!service.hasProfile) {return}
                    const keys: Array<Workspace.ScreenKeys> = Object.entries(DefaultWorkspace)
                        .filter(([key, screen]: [string, Workspace.Screen]) => key !== "dashboard" && screen.hidden !== true)
                        .map(([key]) => key as Workspace.ScreenKeys)
                    const screen = service.layout.screen
                    const current = screen.getValue()
                    if (isNull(current) || !keys.includes(current)) {return}
                    screen.setValue(Arrays.getNext(keys, current))
                }
            ),
            gc.register(gs["workspace-prev-screen"].shortcut, () => {
                    if (!service.hasProfile) {return}
                    const keys: Array<Workspace.ScreenKeys> = Objects.entries(DefaultWorkspace)
                        .filter(([key, screen]: [string, Workspace.Screen]) => key !== "dashboard" && screen.hidden !== true)
                        .map(([key]) => key as Workspace.ScreenKeys)
                    const screen = service.layout.screen
                    const current = screen.getValue()
                    if (isNull(current) || !keys.includes(current)) {return}
                    screen.setValue(Arrays.getPrev(keys, current))
                }
            ),
            gc.register(gs["workspace-screen-dashboard"].shortcut, () => service.switchScreen("dashboard")),
            gc.register(gs["workspace-screen-default"].shortcut, () => service.runIfProject(() => service.switchScreen("default"))),
            gc.register(gs["workspace-screen-mixer"].shortcut, () => service.runIfProject(() => service.switchScreen("mixer"))),
            gc.register(gs["workspace-screen-modulation"].shortcut, () => service.runIfProject(() => service.switchScreen("modulation"))),
            gc.register(gs["workspace-screen-piano"].shortcut, () => service.runIfProject(() => service.switchScreen("piano"))),
            gc.register(gs["workspace-screen-project"].shortcut, () => service.runIfProject(() => service.switchScreen("project"))),
            gc.register(gs["workspace-screen-shadertoy"].shortcut, () => service.runIfProject(() => service.switchScreen("shadertoy"))),
            gc.register(gs["workspace-screen-tap"].shortcut, () => service.runIfProject(() => service.switchScreen("tap"))),
            gc.register(gs["show-preferences"].shortcut, () => RouteLocation.get().navigateTo("/preferences")),
            gc.register(gs["open-spotlight"].shortcut, () => service.spotlight.toggle()),
            gc.register(gs["open-spotlight-alt"].shortcut, () => service.spotlight.toggle()),
            gc.register(gs["call-toggle-mic"].shortcut, () => service.callService.ifSome(call => call.toggleMic())),
            gc.register(gs["call-toggle-camera"].shortcut, () => service.callService.ifSome(call => call.toggleCamera())),
            gc.register(gs["call-toggle-hand"].shortcut, () => service.callService.ifSome(call => call.toggleHand()))
        )
    }
}