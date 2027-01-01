import {Exec, Func, isDefined, isInstanceOf, Option, UUID} from "@opendaw/lib-std"
import {Browser} from "@opendaw/lib-dom"
import {MidiKeys, ppqn} from "@opendaw/lib-dsp"
import {AudioUnitBox, ChordEventBox, NoteRegionBox} from "@opendaw/studio-boxes"
import {AutomatableParameterFieldAdapter, ChordEventBoxAdapter, InstrumentFactories} from "@opendaw/studio-adapters"
import {EffectFactories, PluginPresetFiles} from "@opendaw/studio-core"
import {StudioService} from "@/service/StudioService"
import {WclapWindows} from "@/service/WclapWindows"
import {intersectRect, Rect, TourPlacement} from "@/ui/tour/TourPlacement"
import {ChordTrackShortcuts, DegreeShortcuts} from "@/ui/shortcuts/ChordTrackShortcuts"
import {AssetLocation} from "@/ui/browse/AssetLocation"
import {BrowseScope} from "@/ui/browse/BrowseScope"
import {GlobalShortcuts} from "@/ui/shortcuts/GlobalShortcuts"
import {PanelType} from "@/ui/workspace/PanelType"
import {TutorialActionOf, TutorialEffectAction, TutorialNote} from "./Tutorial"
import {BarRange, NoteIssue, TutorialChecks} from "./TutorialChecks"
import {TutorialSettings} from "./TutorialSettings"
import {TutorialSnap} from "./TutorialSnap"
import {DeviceBrowserItem, DeviceBrowserTarget, NoteEditorTarget, TutorialTargets} from "./TutorialTargets"
import {TutorialDevice, TutorialPosition, TutorialState} from "./TutorialState"

export type TutorialHighlight = {
    readonly element: Element
    readonly ring: Option<Rect>
    // the card stays outside of this
    readonly around: Rect
    readonly placement: TourPlacement
    readonly dialog: Option<HTMLDialogElement>
}

// brings the target into view, once for each key
export type TutorialReveal = { readonly key: string, readonly run: Exec }

// what the user has to do right now
export type TutorialStage = {
    readonly hint: string
    readonly highlight: Option<TutorialHighlight>
    readonly reveal: Option<TutorialReveal>
}

type Span = { readonly ring: Rect, readonly isShorter: boolean }

export class TutorialStages {
    // between a target and the frame around it
    static readonly RingPadding = 4
    // half a track row
    static readonly MinVisible = 24

    readonly #service: StudioService
    readonly #state: TutorialState
    readonly #settings: TutorialSettings

    constructor(service: StudioService,
                state: TutorialState,
                settings: TutorialSettings) {
        this.#service = service
        this.#state = state
        this.#settings = settings
    }

    of({action}: TutorialPosition): TutorialStage {
        switch (action.type) {
            case "add-instrument":
                return this.#addInstrument(action)
            case "add-plugin":
                return this.#openInstruments({key: "Wclap", plugin: {id: action.plugin, name: action.name}}, action.name)
            case "add-effect":
            case "add-midi-effect":
            case "add-script":
                return this.#addEffect(action)
            case "set-key":
                return this.#setKey(action)
            case "set-tempo":
                return TutorialTargets.tempo.mapOr(element =>
                    this.#at(`Double-click the number above "bpm", type ${action.bpm} and press Enter.`, element, "below"), () => this.#lost())
            case "set-volume":
                return this.#setVolume(action)
            case "add-chord":
                return this.#addChord(action)
            case "place-sample":
                return this.#placeSample(action)
            case "region-length":
                return this.#regionLength(action)
            case "create-region":
                return this.#createRegion(action)
            case "draw-notes":
                return this.#drawNotes(action)
            case "loop-region":
                return this.#loopRegion(action)
            case "loop-bars":
                return this.#loopBars(action)
            case "loop-on":
                return TutorialTargets.loopButton.mapOr(element =>
                    this.#at("Click the loop button.", element, "below"), () => this.#lost())
            case "set-value":
                return this.#onControl(action, parameter =>
                    `Double-click the value of "${parameter.name}", type ${TutorialChecks.entryOf(parameter, action.value)} and press Enter.`)
            case "choose-value":
                return this.#onControl(action, () => `Click ${action.choice}.`)
            case "choose-menu":
                return this.#chooseMenu(action)
            case "rename":
                return this.#rename(action)
            case "choose-sound":
                return this.#chooseSound(action)
            case "listen":
                return TutorialTargets.play.mapOr(element => this.#service.engine.isPlaying.getValue()
                    ? this.#withoutFrame(this.#at("Listen to the music. Click Next when you are ready.", element, "below"))
                    : this.#at("Press the space bar or click the play button.", element, "below"), () => this.#lost())
        }
    }

    #addInstrument({instrument, preset}: TutorialActionOf<"add-instrument">): TutorialStage {
        return this.#openInstruments({key: instrument, preset}, preset ?? InstrumentFactories.Named[instrument].defaultName)
    }

    #openInstruments(item: DeviceBrowserItem, name: string): TutorialStage {
        return TutorialTargets.deviceBrowser.match({
            none: () => this.#state.strayInstrument().match({
                none: () => TutorialTargets.addInstrument.mapOr(element => this.#onAddInstrument(element), () => this.#lost()),
                some: unit => this.#onHeader(unit, notNeeded(nameOf(unit), "track"))
            }),
            some: browser => browser.slot.type === "new-instrument"
                ? this.#inBrowser(browser, item, name)
                : this.#wrongBrowser(browser)
        })
    }

    #onAddInstrument(element: HTMLElement): TutorialStage {
        const {MinVisible} = TutorialStages
        if (this.#isWindowTooLow()) {return this.#tooLow()}
        const rect = rectOf(element)
        const visible = TutorialTargets.lanes.flatMap(({view}) => intersectRect(rect, view()))
        const reveal = Option.wrap({key: "add instrument", run: () => element.scrollIntoView({block: "nearest"})})
        return visible.mapOr(({height}) => height >= MinVisible, false)
            ? {...this.#at("Click \"Add instrument\".", element, "below"), reveal}
            : {hint: "Scroll down in the tracks until you see \"Add instrument\".", highlight: Option.None, reveal}
    }

    #addEffect(action: TutorialEffectAction): TutorialStage {
        const chain = TutorialChecks.chainOf(action)
        const name = TutorialChecks.labelOf(action).unwrapOrElse(EffectFactories.MergedNamed[action.effect].defaultName)
        const unit = this.#state.instrument(action.instrument)
        const misordered = this.#state.misorderedBefore(action).unwrapOrUndefined()
        const browser = TutorialTargets.deviceBrowser.unwrapOrUndefined()
        if (isDefined(browser)) {
            const {slot} = browser
            return slot.type === "insert" && slot.accepts === chain && slot.host.audioUnitBoxAdapter().box === unit
                ? this.#inBrowser(browser, itemOf(action), name)
                : this.#wrongBrowser(browser)
        }
        return this.#onDevices(unit, panel => {
            if (isDefined(misordered)) {
                const device = this.#state.device(action.as)
                return this.#inPanel(device, panel, TutorialTargets.deviceOf(device.address).map(({header}) => header),
                    `Drag the header of "${name}" to the right of "${misordered.label.getValue()}".`)
            }
            const stray = this.#state.strayEffect(action.instrument, chain).unwrapOrUndefined()
            if (isDefined(stray)) {
                return this.#inPanel(stray, panel, TutorialTargets.deviceOf(stray.address).map(({header}) => header),
                    notNeeded(stray.label.getValue(), "device"))
            }
            const last = TutorialChecks.effectsOf(unit, chain)
                .toSorted((left, right) => left.index.getValue() - right.index.getValue()).at(-1)
            const device = last ?? this.#state.device(action.instrument)
            return this.#inPanel(device, panel, TutorialTargets.devicePanel.flatMap(({insertSlot}) =>
                    insertSlot(`${chain}:${isDefined(last) ? UUID.toString(last.address.uuid) : "lead"}`)),
                "Click the plus button in the orange frame.")
        })
    }

    #setKey({root, scale}: TutorialActionOf<"set-key">): TutorialStage {
        const key = this.#state.project.timelineBoxAdapter.keyTrack.keyAt(0)
        const choice = key.root === root
            ? `"Scale", then "${MidiKeys.StockScales.find(({bits}) => bits === scale)?.name ?? ""}"`
            : `"Root", then "${MidiKeys.Names.English[root]}"`
        return TutorialTargets.key.mapOr(element =>
            this.#at(`Right-click "key" in the orange frame and choose ${choice}.`, element, "below"), () => this.#lost())
    }

    #setVolume({track, value}: TutorialActionOf<"set-volume">): TutorialStage {
        const unit = this.#state.track(track)
        const volume = TutorialChecks.volumeOf(this.#state.project, unit)
        const stage = this.#onHeader(unit, `Double-click the yellow knob, type ${TutorialChecks.entryOf(volume, value)} and press Enter.`)
        return TutorialTargets.controlOf(volume.address).mapOr(control => ({
            ...stage, highlight: stage.highlight.map(highlight =>
                ({...highlight, ring: intersectRect(rectOf(solidOf(control)), highlight.around)}))
        }), () => stage)
    }

    #chooseSound({device: name, sound, hint}: TutorialActionOf<"choose-sound">): TutorialStage {
        const device = this.#state.device(name)
        if (TutorialChecks.isOdplug(device)) {return this.#choosePreset(device, this.#state.unitOf(name), sound)}
        const stage = this.#onDevices(this.#state.unitOf(name), panel => this.#inPanel(device, panel,
            TutorialTargets.deviceOf(device.address).flatMap(({header}) => Option.wrap(header.parentElement)),
            hint), device)
        return WclapWindows.isOpen(UUID.toString(device.address.uuid)) ? this.#withoutFrame(stage) : stage
    }

    #choosePreset(device: TutorialDevice, unit: AudioUnitBox, name: string): TutorialStage {
        return this.#onDevices(unit, panel => PluginPresetFiles.of(device.name).match({
            none: () => this.#inPanel(device, panel, Option.None, "One moment, the device is loading."),
            some: ({presets}) => {
                const preset = presets.find(preset => preset.name === name)
                if (!isDefined(preset)) {
                    return this.#inPanel(device, panel, Option.None,
                        `"${device.label.getValue()}" has no preset "${name}" any more, so the tutorial cannot go on. Click "Quit", the project stays open.`)
                }
                const path = isDefined(preset.group) ? `"${preset.group}", then "${name}"` : `"${name}"`
                const hint = `Click the folder in the orange frame and choose ${path}.`
                return TutorialTargets.windowPresetMenuOf(device.address).match({
                    none: () => this.#inPanel(device, panel, TutorialTargets.presetMenuOf(device.address), hint),
                    some: element => this.#at(hint, element, "below")
                })
            }
        }), device)
    }

    #addChord(action: TutorialActionOf<"add-chord">): TutorialStage {
        const {project} = this.#state
        const {snapping, primaryVisibility: {chords}} = this.#service.timeline
        const range = TutorialChecks.chordRange(project.timelineBoxAdapter.signatureTrack, action)
        const {from, to} = range
        // a short chord needs a closer look
        const zoom: Option<BarRange> = isDefined(action.start) || isDefined(action.duration)
            ? Option.wrap(TutorialChecks.barRange(project.timelineBoxAdapter.signatureTrack, {type: "loop-bars", bar: action.bar, bars: 2}))
            : Option.None
        const chord = TutorialChecks.chordIn(project, range).unwrapOrUndefined()
        if (this.#isWindowTooLow()) {return this.#tooLow()}
        const remove = `Click it and press ${ChordTrackShortcuts["delete-selection"].shortcut.format().join("")}.`
        if (!isDefined(chord)) {
            return this.#onChords(range, zoom, "Double-click in the orange frame to add a chord.")
        }
        if (!chords.getValue()) {return this.#lostChords()}
        if (chord.position !== from) {
            return this.#onChords({from: chord.position, to: chord.complete}, zoom, `The chord in the orange frame is not in its place. ${remove}`)
        }
        if (chord.complete !== to) {
            return TutorialSnap.isUseful(snapping, to, to - from)
                ? this.#onChords(range, zoom, "Drag the right end of the chord to the right end of the orange frame.")
                : this.#onSnap(TutorialTargets.timelineSnap, TutorialSnap.choiceOf(snapping, to, to - from))
        }
        return this.#onChords(range, zoom, TutorialChecks.isPlainChord(chord)
            ? `${this.#takesKeys(chord) ? "Press" : "Click the chord in the orange frame and press"} the key ${DegreeShortcuts[action.degree - 1].shortcut.format().join("").replace("#", "")}.`
            : `The chord in the orange frame was changed. ${remove}`)
    }

    // a new chord is selected and has the focus, a key changes all selected ones
    #takesKeys({box}: ChordEventBoxAdapter): boolean {
        const {selection} = this.#state.project
        const chords = selection.selected().filter(({box}) => isInstanceOf(box, ChordEventBox))
        return chords.length === 1 && chords[0].box === box
            && TutorialTargets.chordTrack.mapOr(({parentElement, ownerDocument}) => parentElement?.contains(ownerDocument.activeElement) ?? false, false)
    }

    #onChords({from, to}: BarRange, zoom: Option<BarRange>, hint: string): TutorialStage {
        return TutorialTargets.chordTrack.mapOr(canvas => {
            const {range} = this.#service.timeline
            const area = rectOf(canvas)
            const start = range.unitToX(from)
            const end = range.unitToX(to)
            const isOutside = start < 0 || end > area.width
            const ring = intersectRect({x: area.x + start, y: area.y, width: end - start, height: area.height}, area)
            return {
                hint: isOutside ? "Scroll sideways in the timeline until you see the orange frame." : hint,
                highlight: Option.wrap({element: canvas, ring, around: ring.unwrapOrElse(area), placement: "below", dialog: Option.None}),
                reveal: zoom.match({
                    none: () => isOutside
                        ? Option.wrap({key: `chord ${from}`, run: () => range.showUnitInterval(0, to * 1.25)})
                        : Option.None,
                    some: ({from: min, to: max}) => Option.wrap({key: `chord ${from}`, run: () => range.zoomRange(min, max)})
                })
            }
        }, () => this.#lostChords())
    }

    #lostChords(): TutorialStage {
        const {chords} = this.#service.timeline.primaryVisibility
        return chords.getValue() ? this.#lost() : {
            hint: `Press ${shortcutOf("toggle-chord-track")} to show the chord track.`, highlight: Option.None,
            reveal: Option.wrap({key: "chord track", run: () => chords.setValue(true)})
        }
    }

    #placeSample({sample: uuid, name, bar, as}: TutorialActionOf<"place-sample">): TutorialStage {
        const {signatureTrack} = this.#state.project.timelineBoxAdapter
        const start = TutorialChecks.barStart(signatureTrack, bar)
        const placed = this.#state.sample(as).unwrapOrUndefined()
        if (isDefined(placed)) {
            const {unit, region} = placed
            const duration = TutorialChecks.durationOf(this.#state.project, region)
            return TutorialSnap.isUseful(this.#service.timeline.snapping, start, signatureTrack.barLengthAt(start))
                ? this.#onLane(unit, start, duration, "Drag the region into the orange frame.")
                : this.#onSnap(TutorialTargets.timelineSnap, "Bar")
        }
        const stray = this.#state.strayInstrument().unwrapOrUndefined()
        if (isDefined(stray)) {
            return this.#onHeader(stray, `"${nameOf(stray)}" has no region with this sample. Click the three dots of this track, choose "Delete '${nameOf(stray)}'" and drag the sample again.`)
        }
        // dropped on the clips it becomes a clip
        const {range, clips: {visible}} = this.#service.timeline
        return TutorialTargets.sampleBrowser.match({
            none: () => this.#minimized(PanelType.BrowserPanel, "Browser").unwrapOrElse(() => {
                const {browseScope} = this.#service.layout
                return browseScope.getValue() === BrowseScope.Samples ? this.#lost() : {
                    hint: "Click \"Samples\" at the top of the browser.", highlight: Option.None,
                    reveal: Option.wrap({key: "samples", run: () => this.#settings.set(browseScope, BrowseScope.Samples)})
                }
            }),
            some: ({list, search, location}) => ({
                ...TutorialTargets.sampleOf(uuid)
                    .flatMap(element => intersectRect(rectOf(element), rectOf(list)).map(() => element))
                    .mapOr(element => this.#at(
                        `Drag "${name}" into the empty space below the last track, to the start of bar ${bar}.`, element, "below"),
                        () => this.#at(searchHintOf(name), search, "below")),
                reveal: Option.wrap({
                    key: `sample ${uuid} ${location.getValue()} ${visible.getValue()}`, run: () => {
                        this.#settings.set(location, AssetLocation.OpenDAW)
                        this.#settings.set(visible, false)
                        if (range.unitToX(start) < 0) {range.showUnitInterval(0, (start + signatureTrack.barLengthAt(start) * 4) * 1.25)}
                    }
                })
            })
        })
    }

    #regionLength({region: name, bars}: TutorialActionOf<"region-length">): TutorialStage {
        const {signatureTrack} = this.#state.project.timelineBoxAdapter
        const sample = this.#state.sample(name).unwrapOrUndefined()
        const {unit, region} = isDefined(sample) ? sample : {unit: this.#state.regionOwner(name), region: this.#state.region(name)}
        const position = region.position.getValue()
        const duration = TutorialChecks.lengthOfBars(signatureTrack, position, bars)
        if (!this.#state.isLoopIntact(name)) {
            return this.#onLane(unit, position, duration,
                `That changed the part that repeats. Undo it with ${shortcutOf("project-undo")} and drag at the very top of the region.`)
        }
        if (!TutorialSnap.isUseful(this.#service.timeline.snapping, position + duration, duration)) {
            return this.#onSnap(TutorialTargets.timelineSnap, "Bar")
        }
        const {range} = this.#service.timeline
        const stage = this.#onLane(unit, position, duration,
            "Drag the right end of the region to the right end of the orange frame. Take it at the very top, in the strip with the name.")
        return {
            ...stage, reveal: Option.wrap({
                key: `length of ${name} ${stage.reveal.mapOr(({key}) => key, "")}`, run: () => {
                    stage.reveal.ifSome(({run}) => run())
                    range.showUnitInterval(0, (position + Math.max(duration, TutorialChecks.durationOf(this.#state.project, region))) * 1.25)
                }
            })
        }
    }

    #chooseMenu({device: name, menu, choice}: TutorialActionOf<"choose-menu">): TutorialStage {
        const device = this.#state.device(name)
        return this.#onDevices(this.#state.unitOf(name), panel => this.#inPanel(device, panel,
            TutorialTargets.deviceOf(device.address).flatMap(({header}) => Option.wrap(header.parentElement)),
            `Click ${menu} and choose ${choice}.`), device)
    }

    #createRegion({instrument, bar, as}: TutorialActionOf<"create-region">): TutorialStage {
        const audioUnit = this.#state.instrument(instrument)
        const {signatureTrack} = this.#state.project.timelineBoxAdapter
        const position = TutorialChecks.barStart(signatureTrack, bar)
        const duration = signatureTrack.barLengthAt(position)
        const regions = this.#state.strayRegions(instrument, as)
        const region = TutorialChecks.findRegion(audioUnit, position).unwrapOrUndefined()
        if (isDefined(region)) {
            return region.duration.getValue() === duration
                ? this.#loopRegion({type: "loop-region", region: as, duration})
                : this.#onLane(audioUnit, position, duration, "Drag the right end of the region to the right end of the orange frame.")
        }
        if (regions.length > 0 && !TutorialSnap.isUseful(this.#service.timeline.snapping, position, duration)) {
            return this.#onSnap(TutorialTargets.timelineSnap, "Bar")
        }
        const isCut = regions.some(region => region.position.getValue() > position
            && region.position.getValue() + region.duration.getValue() === position + duration)
        return this.#onLane(audioUnit, position, duration, isCut
            ? "Drag the left end of the region to the left end of the orange frame."
            : regions.length > 0
                ? "Drag the region into the orange frame."
                : "Double-click in the orange frame to create the region.")
    }

    #drawNotes(action: TutorialActionOf<"draw-notes">): TutorialStage {
        const {region, notes, sound} = action
        return this.#inNoteEditor(region, editor => this.#state.issueOf(action).match({
            none: () => this.#lost(),
            some: issue => {
                const name = isDefined(sound) ? `the ${sound}` : MidiKeys.toFullString(issue.note.pitch)
                return this.#onNote(editor, issue, notes.length > 1 ? `${name} (${notes.indexOf(issue.note) + 1} of ${notes.length})` : name)
            }
        }))
    }

    #onNote(editor: NoteEditorTarget, issue: NoteIssue, name: string): TutorialStage {
        const {canvas, reader, snapping, positioner, range} = editor
        const {note} = issue
        const around = rectOf(canvas)
        const position = reader.offset + note.position
        if (issue.type !== "extra" && !TutorialSnap.isUseful(snapping, position, note.duration)) {
            return this.#onSnap(TutorialTargets.editorSnap, TutorialSnap.choiceOf(snapping, position, note.duration))
        }
        // a double-click further right would start a later note
        const rect = noteRect(editor, issue.type === "missing" ? {...note, duration: Math.min(note.duration, snapping.value(position))} : note)
        const isRowOutside = rect.y < around.y || rect.y + rect.height > around.y + around.height
        const isTimeOutside = rect.x < around.x || rect.x + rect.width > around.x + around.width
        const isOutside = isRowOutside || isTimeOutside
        return {
            hint: isOutside
                ? isRowOutside
                    ? `Scroll up or down in the note editor until you see the row ${MidiKeys.toFullString(note.pitch)}.`
                    : "Scroll sideways in the note editor until you see the orange frame."
                : hintOf(issue, name),
            highlight: Option.wrap({element: canvas, ring: intersectRect(rect, around), around, placement: "above", dialog: Option.None}),
            reveal: isOutside ? Option.wrap({
                key: `note ${note.pitch} ${note.position}`,
                run: () => {
                    if (isRowOutside) {positioner.centerNote = note.pitch}
                    if (isTimeOutside) {range.zoomRange(reader.offset, reader.offset + reader.loopDuration)}
                }
            }) : Option.None
        }
    }

    #loopRegion({region: name, duration}: TutorialActionOf<"loop-region">): TutorialStage {
        return this.#inNoteEditor(name, ({canvas, range, reader, snapping}) => {
            if (!TutorialSnap.isUseful(snapping, reader.offset + duration, duration)) {
                return this.#onSnap(TutorialTargets.editorSnap, TutorialSnap.choiceOf(snapping, reader.offset + duration, duration))
            }
            const around = rectOf(canvas)
            const {ring, isShorter} = spanOf(around, range.unitToX(reader.offset + duration), range.unitToX(reader.offset + reader.loopDuration))
            const {RingPadding} = TutorialStages
            // the edges of the frame lie on the lines
            const inner = {...ring, x: ring.x + RingPadding, width: Math.max(1, ring.width - RingPadding * 2)}
            return {
                hint: isShorter
                    ? "The repeated part is too short. Drag the left edge of the orange frame to its right edge."
                    : "Drag the right edge of the orange frame to its left edge.",
                highlight: Option.wrap({element: canvas, ring: intersectRect(inner, around), around, placement: "above", dialog: Option.None}),
                reveal: Option.wrap({key: `loop of ${name}`, run: () => range.zoomRange(reader.offset, reader.offset + reader.loopDuration)})
            }
        })
    }

    #loopBars(action: TutorialActionOf<"loop-bars">): TutorialStage {
        const {timelineBox: {loopArea}, timelineBoxAdapter: {signatureTrack}} = this.#state.project
        const target = TutorialChecks.barRange(signatureTrack, action)
        const from = loopArea.from.getValue()
        const to = loopArea.to.getValue()
        if (this.#isWindowTooLow()) {return this.#tooLow()}
        if (!TutorialSnap.isUseful(this.#service.timeline.snapping, target.to, target.to - target.from)) {
            return this.#onSnap(TutorialTargets.timelineSnap, "Bar")
        }
        return TutorialTargets.loopArea.mapOr(({canvas, range}) => {
            const area = rectOf(canvas)
            const isEnd = to !== target.to
            const {ring, isShorter} = isEnd
                ? spanOf(area, range.unitToX(target.to), range.unitToX(to))
                : spanOf(area, range.unitToX(target.from), range.unitToX(from))
            const handle: Rect = {x: isEnd ? ring.x : ring.x - area.height, y: ring.y, width: ring.width + area.height, height: ring.height}
            const visible = intersectRect(handle, area)
            return {
                hint: `Drag the yellow handle at the ${isShorter ? "left" : "right"} end of the orange frame to its ${isShorter ? "right" : "left"} end.`,
                highlight: Option.wrap({
                    element: canvas, ring: visible, around: visible.unwrapOrElse(area), placement: "below", dialog: Option.None
                }),
                reveal: Option.wrap({key: "loop area", run: () => range.showUnitInterval(0, Math.max(to, target.to) * 2)})
            }
        }, () => this.#lost())
    }

    #onSnap(target: Option<HTMLElement>, choice: string): TutorialStage {
        return target.mapOr(element =>
            this.#at(`The Snap value does not fit here. Click the box in the orange frame and choose ${choice}.`, element, "below"), () => this.#lost())
    }

    #onControl({device: name, parameter: path, page}: TutorialActionOf<"set-value" | "choose-value">, hintOf: Func<AutomatableParameterFieldAdapter, string>): TutorialStage {
        const device = this.#state.device(name)
        const found = TutorialChecks.findParameter(this.#state.project, device, path)
        if (found.isEmpty()) {
            return this.#onDevices(this.#state.unitOf(name), panel => this.#inPanel(device, panel, Option.None,
                `The script "${device.label.getValue()}" has no "${path}" any more, so the tutorial cannot go on. Click "Quit", the project stays open.`))
        }
        const parameter = found.unwrap()
        const {address, name: label} = parameter
        const hint = hintOf(parameter)
        return this.#onDevices(this.#state.unitOf(name), panel => TutorialTargets.controlOf(address).match({
            none: () => this.#inPanel(device, panel, Option.None, "One moment, the device is loading."),
            some: control => {
                const solid = solidOf(control)
                return solid.isConnected
                    ? this.#inPanel(device, panel, Option.wrap(solid), hint)
                    : this.#inPanel(device, panel, TutorialTargets.deviceOf(device.address).flatMap(({header}) => Option.wrap(header.parentElement)),
                        `This "${label}" is on another page. Click the small "${page ?? ""}" near the left edge of the orange frame.`)
            }
        }), device)
    }

    #rename({instrument, name}: TutorialActionOf<"rename">): TutorialStage {
        const device = this.#state.device(instrument)
        return this.#onDevices(this.#state.instrument(instrument), panel => this.#inPanel(device, panel,
            TutorialTargets.deviceOf(device.address).map(target => target.name),
            `Double-click the name "${device.label.getValue()}", type ${name} and press Enter.`))
    }

    // the device panel has to show the unit first
    #onDevices(unit: AudioUnitBox, stage: Func<HTMLElement, TutorialStage>, device?: TutorialDevice): TutorialStage {
        const {userEditingManager} = this.#state.project
        const panel = TutorialTargets.devicePanel.unwrapOrUndefined()?.element
        if (!isDefined(panel)) {return this.#minimized(PanelType.DevicePanel, "Devices").unwrapOrElse(() => this.#lost())}
        if (!userEditingManager.audioUnit.isEditing(unit.editing)) {
            return this.#onHeader(unit, `Click the track "${nameOf(unit)}" in the orange frame to see its devices.`)
        }
        if (isDefined(device) && device.minimized.getValue()) {
            return this.#inPanel(device, panel, TutorialTargets.deviceOf(device.address).map(({header}) => header),
                `Click the icon at the top of the orange frame to open "${device.label.getValue()}".`)
        }
        return stage(panel)
    }

    #inPanel(device: TutorialDevice, panel: HTMLElement, target: Option<Element>, hint: string): TutorialStage {
        const around = rectOf(panel)
        const element = target.unwrapOrUndefined()
        if (!isDefined(element)) {
            return {
                hint, highlight: Option.wrap({element: panel, ring: Option.None, around, placement: "above", dialog: Option.None}),
                reveal: Option.None
            }
        }
        const rect = rectOf(element)
        const isOutside = rect.x < around.x || rect.x + rect.width > around.x + around.width
        return {
            hint: isOutside ? `Scroll sideways to "${device.label.getValue()}".` : hint,
            highlight: Option.wrap({element, ring: intersectRect(rect, around), around, placement: "above", dialog: Option.None}),
            reveal: isOutside
                ? Option.wrap({key: `device ${device.address}`, run: () => this.#service.revealDevice(device.address.uuid)})
                : Option.None
        }
    }

    #inNoteEditor(name: string, stage: Func<NoteEditorTarget, TutorialStage>): TutorialStage {
        const region: NoteRegionBox = this.#state.region(name)
        return TutorialTargets.noteEditor
            .flatMap(editor => editor.canvas.clientHeight > 0 && region.events.targetVertex.contains(editor.reader.content.box.owners)
                ? Option.wrap(editor) : Option.None)
            .match({
                none: () => this.#onLane(this.#state.regionOwner(name), region.position.getValue(), region.duration.getValue(),
                    "Double-click the region in the orange frame to open its notes."),
                some: editor => this.#isUnderHeader(editor.canvas) ? this.#tooLow() : stage(editor)
            })
    }

    #onLane(audioUnit: AudioUnitBox, position: ppqn, duration: ppqn, hint: string): TutorialStage {
        if (!TutorialChecks.hasRegionTrack(audioUnit)) {
            return {
                hint: `The track of "${nameOf(audioUnit)}" was deleted. Undo that with ${shortcutOf("project-undo")}.`,
                highlight: Option.None, reveal: Option.None
            }
        }
        if (this.#isWindowTooLow()) {return this.#tooLow()}
        const {tool} = this.#service.timeline
        if (tool.getValue() !== "pointer") {
            return {
                hint: "Click the arrow in the row above the tracks. It is the tool for regions.", highlight: Option.None,
                reveal: Option.wrap({key: "tool", run: () => tool.setValue("pointer")})
            }
        }
        const {range} = this.#service.timeline
        return TutorialTargets.lanes.mapOr(({element, rectOf, reveal}) => {
            const highlight = rectOf(audioUnit, position, duration).map((rect): TutorialHighlight =>
                ({element, ring: Option.wrap(rect), around: rect, placement: "below", dialog: Option.None}))
            const {bars} = this.#state.project.timelineBoxAdapter.signatureTrack.toParts(position)
            const whereTo = position < range.unitMax ? "Scroll to the start of the track." : `Scroll the tracks to the right, to bar ${bars + 1}.`
            return {
                hint: highlight.isEmpty() ? whereTo : hint, highlight,
                reveal: Option.wrap({
                    key: `track ${audioUnit.address} ${position}`, run: () => {
                        reveal(audioUnit)
                        if (position + duration > range.unitMax) {range.showUnitInterval(0, (position + duration) * 1.25)}
                    }
                })
            }
        }, () => this.#lost())
    }

    #onHeader(audioUnit: AudioUnitBox, hint: string): TutorialStage {
        if (this.#isWindowTooLow()) {return this.#tooLow()}
        return TutorialTargets.lanes.mapOr(({element, headerOf}) => {
            const highlight = headerOf(audioUnit).map((rect): TutorialHighlight =>
                ({element, ring: Option.wrap(rect), around: rect, placement: "below", dialog: Option.None}))
            return {
                hint: highlight.isEmpty() ? `Scroll in the tracks until you see "${nameOf(audioUnit)}".` : hint,
                highlight, reveal: this.#revealTrack(audioUnit)
            }
        }, () => this.#lost())
    }

    // the panels keep a minimum height, so the timeline moves below the header first
    #isWindowTooLow(): boolean {
        const {lanes, loopArea} = TutorialTargets
        return lanes.mapOr(({element, view}) => element.isConnected && view().height < TutorialStages.MinVisible, false)
            || loopArea.mapOr(({canvas}) => canvas.isConnected && this.#isUnderHeader(canvas), false)
    }

    #isUnderHeader(element: HTMLElement): boolean {
        return TutorialTargets.play.mapOr(button => button.ownerDocument === element.ownerDocument
            && element.getBoundingClientRect().top < button.getBoundingClientRect().bottom, false)
    }

    #minimized(type: PanelType, name: string): Option<TutorialStage> {
        const {panelLayout} = this.#service
        return panelLayout.getByType(type).panelState.mapOr(({isMinimized}) => isMinimized, false)
            ? Option.wrap({
                hint: `Click "${name}" to open the panel.`, highlight: Option.None,
                reveal: Option.wrap({key: name, run: () => panelLayout.showIfAvailable(type)})
            })
            : Option.None
    }

    #tooLow(): TutorialStage {
        return {
            hint: `The window is too low for this step. Make it taller, or zoom out with ${Browser.isMacOS() ? "⌘" : "Ctrl"} and the minus key.`,
            highlight: Option.None, reveal: Option.None
        }
    }

    #revealTrack(audioUnit: AudioUnitBox): Option<TutorialReveal> {
        return TutorialTargets.lanes.map(({reveal}) => ({key: `track ${audioUnit.address}`, run: () => reveal(audioUnit)}))
    }

    #inBrowser(browser: DeviceBrowserTarget, item: DeviceBrowserItem, name: string): TutorialStage {
        const {search, ok, list} = browser
        if (browser.isPicked(item)) {return this.#inDialog(browser, "Click Ok to keep it.", ok, Option.None)}
        const place = browser.placeOf(item)
        const reveal = Option.wrap({key: `browser ${name}`, run: () => this.#settings.showAll(browser)})
        switch (place.type) {
            case "visible": {
                const entry = rectOf(place.element)
                const isListed = intersectRect(entry, rectOf(list)).mapOr(({height}) => height > entry.height - 1, false)
                return isListed
                    ? this.#inDialog(browser, `Click "${name}" in the list.${isDefined(item.plugin) ? " If it shows \"Load\", click that too." : ""}`, place.element, reveal)
                    : this.#inDialog(browser, searchHintOf(name), search, reveal)
            }
            case "hidden":
                return this.#inDialog(browser, hiddenHintOf(place.by, name), place.element, reveal)
            case "loading":
                return this.#inDialog(browser, "One moment, the list is loading.", list, reveal)
            case "unknown":
                return this.#inDialog(browser, `"${name}" could not be loaded. Check your internet connection and open this tutorial again.`,
                    list, reveal)
        }
    }

    #wrongBrowser(browser: DeviceBrowserTarget): TutorialStage {
        return this.#inDialog(browser, "This is not the right list. Click Cancel.", browser.cancel, Option.None)
    }

    #inDialog({dialog}: DeviceBrowserTarget, hint: string, element: Element, reveal: Option<TutorialReveal>): TutorialStage {
        return {
            hint, reveal, highlight: Option.wrap({
                element, ring: intersectRect(rectOf(element), rectOf(dialog)), around: rectOf(dialog),
                placement: "below", dialog: Option.wrap(dialog)
            })
        }
    }

    #at(hint: string, element: HTMLElement, placement: TourPlacement): TutorialStage {
        const rect = rectOf(element)
        return {
            hint, highlight: Option.wrap({element, ring: Option.wrap(rect), around: rect, placement, dialog: Option.None}),
            reveal: Option.None
        }
    }

    #withoutFrame({hint, highlight, reveal}: TutorialStage): TutorialStage {
        return {hint, highlight: highlight.map(target => ({...target, ring: Option.None})), reveal}
    }

    #lost(): TutorialStage {
        return this.#minimized(PanelType.Timeline, "Timeline").unwrapOrElse(() => ({
            hint: "Click the first icon in the row at the top right to go back to the arrangement.",
            highlight: Option.None, reveal: Option.None
        }))
    }
}

const itemOf = (action: TutorialEffectAction): DeviceBrowserItem => action.type === "add-script"
    ? {key: action.effect, script: action.script}
    : {key: action.effect, preset: action.preset}

const shortcutOf = (name: keyof typeof GlobalShortcuts): string => GlobalShortcuts[name].shortcut.format().join("")

const nameOf = (unit: AudioUnitBox): string => TutorialChecks.instrumentOf(unit).mapOr(({label}) => label.getValue(), "")

const notNeeded = (name: string, place: string): string =>
    `"${name}" is not needed here. Click the three dots of this ${place} and choose "Delete '${name}'".`

const searchHintOf = (name: string): string =>
    `Click the search field and type the first letters of "${name}". You do not need the whole name, the list gets shorter with every letter.`

const hiddenHintOf = (by: "toggle" | "tag" | "search", name: string): string => {
    switch (by) {
        case "toggle":
            return `Switch on all of these buttons, one of them hides "${name}".`
        case "tag":
            return "Click \"All\" at the top of this list."
        case "search":
            return searchHintOf(name)
    }
}

const hintOf = (issue: NoteIssue, name: string): string => {
    switch (issue.type) {
        case "extra":
            return "The note in the orange frame does not belong here. Double-click it to delete it."
        case "misplaced":
            return "The note is next to its place. Drag it into the orange frame."
        case "length":
            return `The note is too ${issue.tooLong ? "long" : "short"}. Drag its right end to the right end of the orange frame.`
        case "missing":
            return `Double-click in the orange frame to draw ${name}.`
    }
}

const noteRect = ({canvas, range, positioner, reader}: NoteEditorTarget, {pitch, position, duration}: TutorialNote): Rect => {
    const {x, y} = rectOf(canvas)
    const start = range.unitToX(reader.offset + position)
    const end = range.unitToX(reader.offset + position + duration)
    return {x: x + start, y: y + positioner.pitchToY(pitch), width: end - start, height: positioner.noteHeight}
}

// between where a line belongs and where it is
const spanOf = ({x, y, height}: Rect, target: number, current: number): Span =>
    ({ring: {x: x + Math.min(target, current), y, width: Math.abs(target - current), height}, isShorter: current < target})

const solidOf = (element: Element): Element => {
    const child = element.firstElementChild
    return isDefined(child) && getComputedStyle(element).display === "contents" ? solidOf(child) : element
}

const rectOf = (element: Element): Rect => {
    const {x, y, width, height} = element.getBoundingClientRect()
    return {x, y, width, height}
}
