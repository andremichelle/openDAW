import {isDefined, Option} from "@opendaw/lib-std"
import {MidiKeys, ppqn} from "@opendaw/lib-dsp"
import {AudioUnitBox, NoteRegionBox} from "@opendaw/studio-boxes"
import {InstrumentFactories} from "@opendaw/studio-adapters"
import {StudioService} from "@/service/StudioService"
import {intersectRect, Rect, TourPlacement} from "@/ui/tour/TourPlacement"
import {HistoryWording} from "@/history/HistoryWording"
import {TutorialNote} from "./Tutorial"
import {NoteIssue} from "./TutorialChecks"
import {DeviceBrowserTarget, NoteEditorTarget, TutorialTargets} from "./TutorialTargets"

export type TutorialHighlight = {
    readonly element: HTMLElement
    readonly ring: Option<Rect>
    // the card stays outside of this
    readonly around: Rect
    readonly placement: TourPlacement
    readonly dialog: Option<HTMLDialogElement>
}

// what the user has to do right now
export type TutorialStage = { readonly hint: string, readonly highlight: Option<TutorialHighlight> }

export namespace TutorialStages {
    const Lost: TutorialStage = {hint: "Go back to the arrangement with Shift+1.", highlight: Option.None}

    export const addInstrument = (instrument: InstrumentFactories.Keys): TutorialStage => {
        const {defaultName} = InstrumentFactories.Named[instrument]
        return TutorialTargets.deviceBrowser.match({
            none: () => TutorialTargets.addInstrument.mapOr(element => at("Click \"Add instrument\".", element, "below"), Lost),
            some: browser => {
                if (browser.isPicked(instrument)) {return inBrowser(browser, "Press Ok to keep it.", browser.footer)}
                return browser.entryOf(instrument).match({
                    none: () => inBrowser(browser, `Type "${defaultName}" in the search field.`, browser.search),
                    some: entry => inBrowser(browser, `Click "${defaultName}" in the list.`, entry)
                })
            }
        })
    }

    export const createRegion = ({project}: StudioService, audioUnit: AudioUnitBox, position: ppqn): TutorialStage => {
        const duration = project.timelineBoxAdapter.signatureTrack.barLengthAt(position)
        return onLane(audioUnit, position, duration, "Double-click here to create the region.")
    }

    export const drawNote = (audioUnit: AudioUnitBox, region: NoteRegionBox, issue: NoteIssue): TutorialStage =>
        TutorialTargets.noteEditor
            .flatMap(editor => region.events.targetVertex.contains(editor.reader.content.box.owners)
                ? Option.wrap(editor) : Option.None)
            .match({
                none: () => onLane(audioUnit, region.position.getValue(), region.duration.getValue(),
                    "Double-click the region to open the note editor."),
                some: editor => inEditor(editor, issue)
            })

    export const play = (): TutorialStage => TutorialTargets.play
        .mapOr(element => at("Press Space or click the play button.", element, "below"), Lost)

    const inEditor = (editor: NoteEditorTarget, issue: NoteIssue): TutorialStage => {
        const {canvas, reader, snapping} = editor
        const {note} = issue
        const around = rectOf(canvas)
        const isTooCoarse = snapping.value(reader.offset + note.position) > note.duration
        const snap = TutorialTargets.editorSnap.unwrapOrUndefined()
        if (issue.type !== "extra" && isTooCoarse && isDefined(snap)) {
            return {
                hint: `Set Snap to ${HistoryWording.duration(note.duration)}, or the note gets too long.`,
                highlight: Option.wrap({
                    element: snap, ring: Option.wrap(rectOf(snap)), around, placement: "above", dialog: Option.None
                })
            }
        }
        const ring = intersectRect(noteRect(editor, note), around)
        return {
            hint: ring.isEmpty() ? `Scroll to ${MidiKeys.toFullString(note.pitch)} in the note editor.` : hintOf(issue),
            highlight: Option.wrap({element: canvas, ring, around, placement: "above", dialog: Option.None})
        }
    }

    const hintOf = (issue: NoteIssue): string => {
        const name = MidiKeys.toFullString(issue.note.pitch)
        switch (issue.type) {
            case "extra":
                return `This ${name} does not belong here. Double-click it to delete it.`
            case "length":
                return `${name} is too ${issue.tooLong ? "long" : "short"}. Drag its end to the end of the frame.`
            case "missing":
                return `Double-click here to draw ${name}.`
        }
    }

    const noteRect = ({canvas, range, positioner, reader}: NoteEditorTarget, {pitch, position, duration}: TutorialNote): Rect => {
        const {x, y} = rectOf(canvas)
        const start = range.unitToX(reader.offset + position)
        const end = range.unitToX(reader.offset + position + duration)
        return {x: x + start, y: y + positioner.pitchToY(pitch), width: end - start, height: positioner.noteHeight}
    }

    const onLane = (audioUnit: AudioUnitBox, position: ppqn, duration: ppqn, hint: string): TutorialStage =>
        TutorialTargets.lanes.mapOr(({element, rectOf}) => rectOf(audioUnit, position, duration).match<TutorialStage>({
            none: () => ({hint: "Scroll to the start of the track.", highlight: Option.None}),
            some: rect => ({
                hint, highlight: Option.wrap({element, ring: Option.wrap(rect), around: rect, placement: "below", dialog: Option.None})
            })
        }), Lost)

    const inBrowser = ({dialog}: DeviceBrowserTarget, hint: string, element: HTMLElement): TutorialStage => ({
        hint, highlight: Option.wrap({
            element, ring: intersectRect(rectOf(element), rectOf(dialog)), around: rectOf(dialog),
            placement: "below", dialog: Option.wrap(dialog)
        })
    })

    const at = (hint: string, element: HTMLElement, placement: TourPlacement): TutorialStage => {
        const rect = rectOf(element)
        return {hint, highlight: Option.wrap({element, ring: Option.wrap(rect), around: rect, placement, dialog: Option.None})}
    }

    const rectOf = (element: Element): Rect => {
        const {x, y, width, height} = element.getBoundingClientRect()
        return {x, y, width, height}
    }
}
