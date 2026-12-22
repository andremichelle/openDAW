import {int, isDefined, isInstanceOf, Option} from "@opendaw/lib-std"
import {ppqn} from "@opendaw/lib-dsp"
import {AudioUnitBox, NoteEventBox, NoteEventCollectionBox, NoteRegionBox, TrackBox} from "@opendaw/studio-boxes"
import {InstrumentFactories, SignatureTrackAdapter} from "@opendaw/studio-adapters"
import {Project} from "@opendaw/studio-core"
import {TutorialNote} from "./Tutorial"

export type NoteIssue =
    | { readonly type: "extra", readonly note: TutorialNote }
    | { readonly type: "length", readonly note: TutorialNote, readonly tooLong: boolean }
    | { readonly type: "missing", readonly note: TutorialNote }

export namespace TutorialChecks {
    export const findInstrument = ({rootBox}: Project, key: InstrumentFactories.Keys): Option<AudioUnitBox> =>
        Option.wrap(rootBox.audioUnits.pointerHub.incoming().map(({box}) => box)
            .filter(box => isInstanceOf(box, AudioUnitBox))
            .find(({input}) => input.pointerHub.incoming().some(({box}) => InstrumentFactories.keyOfBox(box) === key)))

    export const barStart = (signatureTrack: SignatureTrackAdapter, bar: int): ppqn =>
        Array.from({length: bar - 1}).reduce<ppqn>(position => position + signatureTrack.barLengthAt(position), 0)

    export const findRegion = ({tracks}: AudioUnitBox, position: ppqn): Option<NoteRegionBox> =>
        Option.wrap(tracks.pointerHub.incoming().map(({box}) => box)
            .filter(box => isInstanceOf(box, TrackBox))
            .flatMap(({regions}) => regions.pointerHub.incoming().map(({box}) => box))
            .filter(box => isInstanceOf(box, NoteRegionBox))
            .find(region => region.position.getValue() === position))

    export const findIssue = (region: NoteRegionBox, expected: ReadonlyArray<TutorialNote>): Option<NoteIssue> => {
        const drawn = notesOf(region)
        const extra = drawn.find((note, index) => !expected.some(other => isSamePlace(other, note))
            || drawn.findIndex(other => isSamePlace(other, note)) !== index)
        if (isDefined(extra)) {return Option.wrap({type: "extra", note: extra})}
        for (const note of expected) {
            const match = drawn.find(other => isSamePlace(other, note))
            if (isDefined(match) && match.duration !== note.duration) {
                return Option.wrap({type: "length", note, tooLong: match.duration > note.duration})
            }
        }
        const missing = expected.find(note => !drawn.some(other => isSamePlace(other, note)))
        return isDefined(missing) ? Option.wrap({type: "missing", note: missing}) : Option.None
    }

    const notesOf = ({events}: NoteRegionBox): ReadonlyArray<TutorialNote> => events.targetVertex.mapOr(({box}) =>
        isInstanceOf(box, NoteEventCollectionBox)
            ? box.events.pointerHub.incoming().map(({box}) => box).filter(box => isInstanceOf(box, NoteEventBox))
                .map(({pitch, position, duration}) =>
                    ({pitch: pitch.getValue(), position: position.getValue(), duration: duration.getValue()}))
            : [], [])

    const isSamePlace = (first: TutorialNote, second: TutorialNote): boolean =>
        first.pitch === second.pitch && first.position === second.position
}
