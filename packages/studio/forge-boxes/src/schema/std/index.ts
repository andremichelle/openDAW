import {RootBox} from "./RootBox"
import {SelectionBox} from "./SelectionBox"
import {ViewStateBox} from "./ViewStateBox"
import {UserInterfaceBox} from "./UserInterface"
import {UploadFileBox} from "./UploadFileBox"
import {TimelineBox} from "./timeline/TimelineBox"
import {TrackBox} from "./timeline/TrackBox"
import {NoteClipBox} from "./timeline/NoteClipBox"
import {ValueClipBox} from "./timeline/ValueClipBox"
import {MarkerBox} from "./timeline/MarkerBox"
import {AudioFileBox} from "./AudioFileBox"
import {SoundfontFileBox} from "./SoundfontFileBox"
import {NeuralAmpModelBox} from "./NeuralAmpModelBox"
import {AudioBusBox, AudioUnitBox, AuxSendBox} from "./AudioUnitBox"
import {CaptureAudioBox, CaptureMidiBox} from "./CaptureBox"
import {
    GrooveFunctionBox,
    GrooveOffsetBox,
    GrooveRandomBox,
    GrooveShuffleBox,
    GrooveStackBox,
    GrooveStackEntryBox
} from "./GrooveBoxes"
import {LfoModulatorBox} from "./modulators/LfoModulatorBox"
import {StepsModulatorBox} from "./modulators/StepsModulatorBox"
import {MacroModulatorBox} from "./modulators/MacroModulatorBox"
import {RandomModulatorBox} from "./modulators/RandomModulatorBox"
import {ModulationBox} from "./ModulationBox"
import {AudioRegionBox} from "./timeline/AudioRegionBox"
import {AudioClipBox} from "./timeline/AudioClipBox"
import {NoteEventBox} from "./timeline/NoteEventBox"
import {NoteEventRepeatBox} from "./timeline/NoteEventRepeatBox"
import {NoteEventChanceBox} from "./timeline/NoteEventChanceBox"
import {NoteEventGroupBox} from "./timeline/NoteEventGroupBox"
import {NoteEventCollectionBox} from "./timeline/NoteEventCollectionBox"
import {NoteRegionBox} from "./timeline/NoteRegionBox"
import {ValueEventBox} from "./timeline/ValueEventBox"
import {ValueEventCurveBox} from "./timeline/ValueEventCurveBox"
import {ValueEventCollectionBox} from "./timeline/ValueEventCollectionBox"
import {ValueRegionBox} from "./timeline/ValueRegionBox"
import {ShadertoyBox} from "./ShadertoyBox"
import {TransientMarkerBox} from "./TransientMarkerBox"
import {WarpMarkerBox} from "./WarpMarkerBox"
import {AudioNoteBox} from "./AudioNoteBox"
import {AudioPitchStretchBox} from "./timeline/AudioPitchStretchBox"
import {AudioTimeStretchBox} from "./timeline/AudioTimeStretchBox"
import {AudioSignalsmithBox} from "./timeline/AudioSignalsmithBox"
import {MetaDataBox} from "./MetaDataBox"
import {ProjectMetaBox} from "./ProjectMetaBox"
import {MIDIControllerBox} from "./MIDIControllerBox"
import {SignatureEventBox} from "./timeline/SignatureEventBox"
import {KeyEventBox} from "./timeline/KeyEventBox"
import {ChordEventBox} from "./timeline/ChordEventBox"

export const Definitions = [
    MetaDataBox, ProjectMetaBox,
    RootBox, SelectionBox, ViewStateBox, UserInterfaceBox, UploadFileBox, ShadertoyBox, MIDIControllerBox,
    TimelineBox, TrackBox,
    NoteEventBox, NoteEventRepeatBox, NoteEventChanceBox, NoteEventGroupBox, NoteEventCollectionBox, NoteRegionBox, NoteClipBox,
    ValueEventBox, ValueEventCollectionBox, ValueEventCurveBox, ValueRegionBox, ValueClipBox, SignatureEventBox,
    AudioRegionBox, AudioClipBox, AudioPitchStretchBox, AudioTimeStretchBox, AudioSignalsmithBox, TransientMarkerBox, WarpMarkerBox, AudioNoteBox,
    MarkerBox, KeyEventBox, ChordEventBox,
    AudioFileBox, SoundfontFileBox, NeuralAmpModelBox,
    AudioUnitBox, CaptureAudioBox, CaptureMidiBox,
    AudioBusBox, AuxSendBox,
    GrooveShuffleBox, GrooveFunctionBox, GrooveRandomBox, GrooveStackBox, GrooveStackEntryBox, GrooveOffsetBox,
    LfoModulatorBox, StepsModulatorBox, MacroModulatorBox, RandomModulatorBox, ModulationBox
]