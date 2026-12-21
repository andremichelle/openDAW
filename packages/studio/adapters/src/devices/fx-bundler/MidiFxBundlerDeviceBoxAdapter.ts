import {Option, Terminator, UUID} from "@opendaw/lib-std"
import {Address, BooleanField, Field, Int32Field, PointerField, StringField} from "@opendaw/lib-box"
import {MidiFxBundlerBox} from "@opendaw/studio-boxes"
import {Pointers} from "@opendaw/studio-enums"
import {AudioEffectDeviceAdapter, CompositeCell, DeviceHost, Devices, MidiEffectDeviceAdapter} from "../../DeviceAdapter"
import {LabeledAudioOutput} from "../../LabeledAudioOutputsOwner"
import {BoxAdaptersContext} from "../../BoxAdaptersContext"
import {IndexedBoxAdapterCollection} from "../../IndexedBoxAdapterCollection"
import {AudioUnitInputAdapter} from "../../audio-unit/AudioUnitInputAdapter"
import {AudioUnitBoxAdapter} from "../../audio-unit/AudioUnitBoxAdapter"
import {DeviceManualUrls} from "../../DeviceManualUrls"
import {FxBundlerMacroBoxAdapter} from "./FxBundlerMacroBoxAdapter"

// A MIDI effect that is also the host of its own MIDI effect chain, so the device panel can open it.
export class MidiFxBundlerDeviceBoxAdapter implements MidiEffectDeviceAdapter, DeviceHost {
    readonly type = "midi-effect"
    readonly accepts = "midi"
    readonly class = "device-host"
    readonly manualUrl = DeviceManualUrls.FxBundler

    readonly #terminator = new Terminator()

    readonly #context: BoxAdaptersContext
    readonly #box: MidiFxBundlerBox
    readonly #midiEffects: IndexedBoxAdapterCollection<MidiEffectDeviceAdapter, Pointers.MIDIEffectHost>
    readonly #macros: IndexedBoxAdapterCollection<FxBundlerMacroBoxAdapter, Pointers.FxBundlerMacro>

    constructor(context: BoxAdaptersContext, box: MidiFxBundlerBox) {
        this.#context = context
        this.#box = box
        this.#midiEffects = this.#terminator.own(IndexedBoxAdapterCollection.create(box.midiEffects,
            effect => context.boxAdapters.adapterFor(effect, Devices.isMidiEffect), Pointers.MIDIEffectHost))
        this.#macros = this.#terminator.own(IndexedBoxAdapterCollection.create(box.macros,
            macro => context.boxAdapters.adapterFor(macro, FxBundlerMacroBoxAdapter), Pointers.FxBundlerMacro))
    }

    get box(): MidiFxBundlerBox {return this.#box}
    get uuid(): UUID.Bytes {return this.#box.address.uuid}
    get address(): Address {return this.#box.address}
    get indexField(): Int32Field {return this.#box.index}
    get labelField(): StringField {return this.#box.label}
    get enabledField(): BooleanField {return this.#box.enabled}
    get minimizedField(): BooleanField {return this.#box.minimized}
    get host(): PointerField<Pointers.MIDIEffectHost> {return this.#box.host}
    get label(): string {return this.#box.label.getValue()}
    get macros(): IndexedBoxAdapterCollection<FxBundlerMacroBoxAdapter, Pointers.FxBundlerMacro> {return this.#macros}

    get audioEffects(): Option<IndexedBoxAdapterCollection<AudioEffectDeviceAdapter, Pointers.AudioEffectHost>> {
        return Option.None
    }
    get midiEffects(): Option<IndexedBoxAdapterCollection<MidiEffectDeviceAdapter, Pointers.MIDIEffectHost>> {
        return Option.wrap(this.#midiEffects)
    }
    get audioEffectsField(): Option<Field<Pointers.AudioEffectHost>> {return Option.None}
    get midiEffectsField(): Option<Field<Pointers.MIDIEffectHost>> {return Option.wrap(this.#box.midiEffects)}
    get inputAdapter(): Option<AudioUnitInputAdapter> {return Option.None}
    get hostsInstrument(): boolean {return false}
    get isAudioUnit(): boolean {return false}
    get inputField(): Field<Pointers.InstrumentHost | Pointers.AudioOutput> {return this.audioUnitBoxAdapter().box.input}
    get tracksField(): Field<Pointers.TrackCollection> {return this.audioUnitBoxAdapter().box.tracks}

    deviceHost(): DeviceHost {
        return this.#context.boxAdapters.adapterFor(this.#box.host.targetVertex.unwrap("host").box, Devices.isHost)
    }
    audioUnitBoxAdapter(): AudioUnitBoxAdapter {return this.deviceHost().audioUnitBoxAdapter()}
    asCompositeCell(): Option<CompositeCell> {return Option.None}

    * labeledAudioOutputs(): Iterable<LabeledAudioOutput> {}

    terminate(): void {this.#terminator.terminate()}
}
