import css from "./NoteEditor.sass?inline"
import {Html, ShortcutManager} from "@opendaw/lib-dom"
import {
    DefaultObservableValue,
    int,
    isDefined,
    isInstanceOf,
    Lifecycle,
    NumberComparator,
    panic,
    Terminable,
    Terminator,
    UUID
} from "@opendaw/lib-std"
import {createElement} from "@opendaw/lib-jsx"
import {StudioService} from "@/service/StudioService.ts"
import {PitchEditor} from "@/ui/timeline/editors/notes/pitch/PitchEditor.tsx"
import {PitchPositioner} from "@/ui/timeline/editors/notes/pitch/PitchPositioner.ts"
import {CaptureMidi, ClipboardManager, NotesClipboard, TimelineRange} from "@opendaw/studio-core"
import {Snapping} from "@/ui/timeline/Snapping.ts"
import {NoteEventBox} from "@opendaw/studio-boxes"
import {PianoRoll} from "@/ui/timeline/editors/notes/pitch/PianoRoll.tsx"
import {ScaleConfig} from "@/ui/timeline/editors/notes/pitch/ScaleConfig.ts"
import {NoteEditorTab, PitchEditorHeader} from "@/ui/timeline/editors/notes/pitch/PitchEditorHeader.tsx"
import {FilteredSelection, NoteEventBoxAdapter, NoteSignal, NoteStreamReceiver, TrackType} from "@opendaw/studio-adapters"
import {ObservableModifyContext} from "@/ui/timeline/ObservableModifyContext.ts"
import {PropertyEditor} from "./property/PropertyEditor.tsx"
import {NoteModifier} from "@/ui/timeline/editors/notes/NoteModifier.ts"
import {installEditorBody} from "@/ui/timeline/editors/EditorBody.ts"
import {EditorMenuCollector} from "@/ui/timeline/editors/EditorMenuCollector.ts"
import {installNoteViewMenu} from "@/ui/timeline/editors/notes/NoteViewMenu.ts"
import {PropertyHeader} from "@/ui/timeline/editors/notes/property/PropertyHeader.tsx"
import {NotePropertyVelocity, PropertyAccessor} from "@/ui/timeline/editors/notes/property/PropertyAccessor.ts"
import {NoteEventOwnerReader} from "@/ui/timeline/editors/EventOwnerReader.ts"
import {createPitchMenu} from "@/ui/timeline/editors/notes/pitch/PitchMenu.ts"
import {NoteEditorShortcuts} from "@/ui/shortcuts/NoteEditorShortcuts"
import {NoteGrouping} from "@/ui/timeline/editors/notes/NoteGrouping.ts"
import {EditWrapper} from "@/ui/wrapper/EditWrapper.ts"
import {NoteTools} from "@/ui/timeline/editors/notes/NoteTools"
import {NoteDrawDefaults} from "@/ui/timeline/editors/notes/NoteDrawDefaults.ts"

const className = Html.adoptStyleSheet(css, "NoteEditor")

type Construct = {
    lifecycle: Lifecycle
    service: StudioService
    menu: EditorMenuCollector
    range: TimelineRange
    snapping: Snapping
    reader: NoteEventOwnerReader
}

const scale = new ScaleConfig()
const ownScale = new ScaleConfig()
const followKey = new DefaultObservableValue(false)
followKey.subscribe(owner => {
    const [from, to] = owner.getValue() ? [scale, ownScale] : [ownScale, scale]
    to.key = from.key
    to.setBits(from.bits)
})
const tab = new DefaultObservableValue<NoteEditorTab>("basic")
const pitchPositioner = new PitchPositioner()

export const NoteEditor =
    ({lifecycle, service, menu: {editMenu, viewMenu}, range, snapping, reader}: Construct) => {
        const {project} = service
        const {captureDevices, editing, engine, boxGraph, boxAdapters} = project
        const resolveCapture = (): CaptureMidi => {
            const track = reader.trackBoxAdapter.unwrap("No CaptureMidi available: event owner has no track")
            const {audioUnit} = track
            const captureBoxName = audioUnit.capture.targetVertex.mapOr(({box}) => box.name, "none")
            console.debug(`resolveCapture unit: ${UUID.toString(audioUnit.address.uuid)}, track type: ${TrackType[track.type]}`)
            const capture = captureDevices.get(audioUnit.address.uuid)
                .unwrap(`No CaptureMidi available: unit has no capture device (capture box: ${captureBoxName})`)
            return isInstanceOf(capture, CaptureMidi)
                ? capture
                : panic(`No CaptureMidi available: unit holds ${captureBoxName}`)
        }
        const captureRef = {current: resolveCapture()}
        const noteReceiver = lifecycle.own(new NoteStreamReceiver(project.liveStreamReceiver))
        const trackBindings = lifecycle.own(new Terminator())
        const bindToTrack = () => {
            const oldCapture = captureRef.current
            for (let pitch = 0; pitch < 128; pitch++) {
                if (noteReceiver.isNoteOn(pitch)) {
                    oldCapture.notify(NoteSignal.off(oldCapture.uuid, pitch))
                }
            }
            trackBindings.terminate()
            captureRef.current = resolveCapture()
            const audioUnitAddress = reader.trackBoxAdapter.unwrap("trackBoxAdapter").audioUnit.address
            noteReceiver.bind(project.liveStreamReceiver, audioUnitAddress)
            trackBindings.own(captureRef.current.subscribeNotes(signal => {
                if (engine.isPlaying.getValue() || !stepRecording.getValue()) {return}
                if (NoteSignal.isOn(signal)) {
                    const {pitch, velocity} = signal
                    const position = snapping.floor(engine.position.getValue())
                    const duration = snapping.value(position)
                    let createdNote = false
                    editing.modify(() => {
                        NoteEventBox.create(boxGraph, UUID.generate(), box => {
                            box.events.refer(eventsField)
                            box.position.setValue(position - reader.offset)
                            box.duration.setValue(duration)
                            box.pitch.setValue(pitch)
                            box.velocity.setValue(velocity)
                        })
                        createdNote = true
                    })
                    if (createdNote) {
                        engine.setPosition(position + duration)
                    }
                }
            }))
        }
        bindToTrack()
        lifecycle.own(reader.subscribeTrackChange(() => {
            if (reader.trackBoxAdapter.nonEmpty()) {bindToTrack()}
        }))
        const {keyTrack} = project.timelineBoxAdapter
        const applyProjectKey = () => {
            if (!followKey.getValue()) {return}
            const {root, bits} = keyTrack.keyAt(engine.position.getValue())
            scale.key = root
            scale.setBits(bits)
        }
        lifecycle.ownAll(
            followKey.catchupAndSubscribe(applyProjectKey),
            engine.position.subscribe(applyProjectKey),
            keyTrack.subscribe(applyProjectKey)
        )
        const stepRecording = lifecycle.own(new DefaultObservableValue(false))
        const modifyContext = new ObservableModifyContext<NoteModifier>()
        const propertyOwner = new DefaultObservableValue<PropertyAccessor>(NotePropertyVelocity)
        const eventsField = reader.content.box.events
        const selection: FilteredSelection<NoteEventBoxAdapter> = lifecycle.own(project.selection
            .createFilteredSelection(box => box instanceof NoteEventBox
                && box.events.targetVertex.contains(eventsField), {
                fx: adapter => adapter.box,
                fy: vertex => project.boxAdapters.adapterFor(vertex.box, NoteEventBoxAdapter)
            }))
        const pitchHeader: HTMLElement = (
            <div className="pitch-header">
                <PitchEditorHeader lifecycle={lifecycle}
                                   selection={selection}
                                   editing={editing}
                                   modifyContext={modifyContext}
                                   positioner={pitchPositioner}
                                   scale={scale}
                                   followKey={followKey}
                                   tab={tab}
                                   seed={EditWrapper.forValue(editing, project.timelineBox.seed)}/>
                <PianoRoll lifecycle={lifecycle}
                           positioner={pitchPositioner}
                           scale={scale}
                           noteReceiver={noteReceiver}
                           captureRef={captureRef}/>
            </div>
        )
        const pitchBody: HTMLElement = (
            <div className="pitch-body">
                <PitchEditor lifecycle={lifecycle}
                             project={project}
                             boxAdapters={boxAdapters}
                             range={range}
                             snapping={snapping}
                             positioner={pitchPositioner}
                             scale={scale}
                             selection={selection}
                             modifyContext={modifyContext}
                             reader={reader}
                             stepRecording={stepRecording}/>
            </div>
        )
        const updateRows = () => {
            const pitches = NoteTools.folded.getValue() ? reader.content.events.asArray().map(({pitch}) => pitch) : []
            pitchPositioner.rows = Array.from(new Set(pitches)).sort(NumberComparator)
        }
        lifecycle.ownAll(
            NoteTools.folded.catchupAndSubscribe(updateRows),
            reader.subscribeChange(updateRows),
            selection.catchupAndSubscribe({
                onSelected: (adapter: NoteEventBoxAdapter) => {
                    adapter.onSelected()
                    NoteDrawDefaults.remember(adapter)
                },
                onDeselected: (adapter: NoteEventBoxAdapter) =>
                    adapter.onDeselected()
            }),
            viewMenu.attach(installNoteViewMenu(range, reader, pitchPositioner, reader.content.events)),
            editMenu.attach(createPitchMenu({
                editing: editing,
                snapping: snapping,
                selection: selection,
                events: reader.content.events,
                stepRecording,
                api: project.api,
                keyAt: position => keyTrack.keyAt(position + reader.offset)
            })),
            installEditorBody({element: pitchBody, range, reader}),
            Html.watchResize(pitchBody, (() => {
                let init = true
                let centerNote: int = 60
                return () => {
                    if (init) {
                        init = false
                        const {content} = reader
                        if (content.events.isEmpty()) {
                            centerNote = 60
                        } else {
                            centerNote = Math.round((content.minPitch + content.maxPitch) / 2)
                        }
                    } else {
                        centerNote = pitchPositioner.centerNote
                    }
                    pitchPositioner.height = pitchHeader.clientHeight
                    pitchPositioner.centerNote = centerNote
                }
            })()))
        const element: HTMLElement = (
            <div className={className} tabIndex={-1} onConnect={(self: HTMLElement) => {
                // Only grab focus when nothing else holds it. A content swap triggered by
                // selecting a region in the timeline re-mounts this editor; stealing focus there
                // would pull it out of the RegionsArea and break region shortcuts/clipboard until
                // the region is clicked again.
                const active = document.activeElement
                if (!isDefined(active) || active === document.body) {self.focus()}
            }}>
                {pitchHeader}
                {pitchBody}
                <PropertyHeader lifecycle={lifecycle}
                                propertyOwner={propertyOwner}/>
                <PropertyEditor lifecycle={lifecycle}
                                range={range}
                                editing={editing}
                                selection={selection}
                                snapping={snapping}
                                propertyOwner={propertyOwner}
                                modifyContext={modifyContext}
                                reader={reader}/>
            </div>
        )
        const shortcuts = ShortcutManager.get().createContext(element, "NoteEditor (Main)")
        const clipboardHandler = NotesClipboard.createHandler({
            getEnabled: () => !engine.isPlaying.getValue(),
            getPosition: () => engine.position.getValue() - reader.offset,
            setPosition: position => engine.setPosition(position + reader.offset),
            editing,
            selection,
            targetAddress: reader.content.box.events.address,
            boxGraph,
            boxAdapters
        })
        lifecycle.ownAll(
            shortcuts,
            shortcuts.register(NoteEditorShortcuts["toggle-step-recording"].shortcut,
                () => stepRecording.setValue(!stepRecording.getValue())),
            shortcuts.register(NoteEditorShortcuts["group-notes"].shortcut,
                () => {NoteGrouping.group(editing, selection, NoteGrouping.lastMode.getValue())}),
            shortcuts.register(NoteEditorShortcuts["ungroup-notes"].shortcut,
                () => {NoteGrouping.ungroup(editing, selection)}),
            shortcuts.register(NoteEditorShortcuts["duplicate-notes"].shortcut, () => {
                const selected = selection.selected()
                if (selected.length === 0) {return false}
                const copies = editing.modify(() => {
                    const duplicates = project.api.duplicateNotes(selected)
                    if (duplicates.length > 0) {
                        selection.deselectAll()
                        duplicates.forEach(adapter => selection.select(adapter))
                    }
                    return duplicates
                }).unwrap("duplicateNotes")
                return copies.length > 0
            }),
            stepRecording.catchupAndSubscribe(owner => document.querySelectorAll("[data-component='cursor']")
                .forEach(cursor => cursor.classList.toggle("step-recording", owner.getValue()))),
            Terminable.create(() => document.querySelectorAll("[data-component='cursor']")
                .forEach(cursor => cursor.classList.remove("step-recording"))),
            ClipboardManager.install(element, clipboardHandler)
        )
        return element
    }
