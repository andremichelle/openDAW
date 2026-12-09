import {Option, StringMapping, Terminator, UUID, ValueMapping} from "@opendaw/lib-std"
import {Address, BooleanField, Field, Int32Field, PointerField, StringField} from "@opendaw/lib-box"
import {AudioFxBundlerBox} from "@opendaw/studio-boxes"
import {Pointers} from "@opendaw/studio-enums"
import {AudioEffectDeviceAdapter, CompositeCell, DeviceHost, Devices, MidiEffectDeviceAdapter} from "../../DeviceAdapter"
import {LabeledAudioOutput} from "../../LabeledAudioOutputsOwner"
import {BoxAdaptersContext} from "../../BoxAdaptersContext"
import {IndexedBoxAdapterCollection} from "../../IndexedBoxAdapterCollection"
import {ParameterAdapterSet} from "../../ParameterAdapterSet"
import {AudioUnitInputAdapter} from "../../audio-unit/AudioUnitInputAdapter"
import {AudioUnitBoxAdapter} from "../../audio-unit/AudioUnitBoxAdapter"
import {DeviceManualUrls} from "../../DeviceManualUrls"
import {FxBundlerMacroBoxAdapter} from "./FxBundlerMacroBoxAdapter"

// An audio effect that is also the host of its own audio effect chain, so the device panel can open it.
export class AudioFxBundlerDeviceBoxAdapter implements AudioEffectDeviceAdapter, DeviceHost {
    readonly type = "audio-effect"
    readonly accepts = "audio"
    readonly class = "device-host"
    readonly manualUrl = DeviceManualUrls.FxBundler

    readonly #terminator = new Terminator()

    readonly #context: BoxAdaptersContext
    readonly #box: AudioFxBundlerBox
    readonly #audioEffects: IndexedBoxAdapterCollection<AudioEffectDeviceAdapter, Pointers.AudioEffectHost>
    readonly #macros: IndexedBoxAdapterCollection<FxBundlerMacroBoxAdapter, Pointers.FxBundlerMacro>
    readonly #parametric: ParameterAdapterSet
    readonly namedParameter // let typescript infer the type

    constructor(context: BoxAdaptersContext, box: AudioFxBundlerBox) {
        this.#context = context
        this.#box = box
        this.#audioEffects = this.#terminator.own(IndexedBoxAdapterCollection.create(box.audioEffects,
            effect => context.boxAdapters.adapterFor(effect, Devices.isAudioEffect), Pointers.AudioEffectHost))
        this.#macros = this.#terminator.own(IndexedBoxAdapterCollection.create(box.macros,
            macro => context.boxAdapters.adapterFor(macro, FxBundlerMacroBoxAdapter), Pointers.FxBundlerMacro))
        this.#parametric = this.#terminator.own(new ParameterAdapterSet(context))
        this.namedParameter = {
            dry: this.#parametric.createParameter(box.dry, ValueMapping.DefaultDecibel,
                StringMapping.numeric({unit: "dB", fractionDigits: 1}), "Dry"),
            wet: this.#parametric.createParameter(box.wet, ValueMapping.DefaultDecibel,
                StringMapping.numeric({unit: "dB", fractionDigits: 1}), "Wet")
        } as const
    }

    get box(): AudioFxBundlerBox {return this.#box}
    get uuid(): UUID.Bytes {return this.#box.address.uuid}
    get address(): Address {return this.#box.address}
    get indexField(): Int32Field {return this.#box.index}
    get labelField(): StringField {return this.#box.label}
    get enabledField(): BooleanField {return this.#box.enabled}
    get minimizedField(): BooleanField {return this.#box.minimized}
    get host(): PointerField<Pointers.AudioEffectHost> {return this.#box.host}
    get label(): string {return this.#box.label.getValue()}
    get macros(): IndexedBoxAdapterCollection<FxBundlerMacroBoxAdapter, Pointers.FxBundlerMacro> {return this.#macros}

    get audioEffects(): Option<IndexedBoxAdapterCollection<AudioEffectDeviceAdapter, Pointers.AudioEffectHost>> {
        return Option.wrap(this.#audioEffects)
    }
    get midiEffects(): Option<IndexedBoxAdapterCollection<MidiEffectDeviceAdapter, Pointers.MIDIEffectHost>> {
        return Option.None
    }
    get audioEffectsField(): Option<Field<Pointers.AudioEffectHost>> {return Option.wrap(this.#box.audioEffects)}
    get midiEffectsField(): Option<Field<Pointers.MIDIEffectHost>> {return Option.None}
    get inputAdapter(): Option<AudioUnitInputAdapter> {return Option.None}
    get hostsInstrument(): boolean {return false}
    get isAudioUnit(): boolean {return false}
    get inputField(): Field<Pointers.InstrumentHost | Pointers.AudioOutput> {return this.audioUnitBoxAdapter().box.input}
    get tracksField(): Field<Pointers.TrackCollection> {return this.audioUnitBoxAdapter().box.tracks}
    // the address a device inside the bundler points its sidechain at to hear the signal entering the bundler
    get inputTapField(): Field<Pointers.SideChain> {return this.#box.input}

    deviceHost(): DeviceHost {
        return this.#context.boxAdapters.adapterFor(this.#box.host.targetVertex.unwrap("host").box, Devices.isHost)
    }
    audioUnitBoxAdapter(): AudioUnitBoxAdapter {return this.deviceHost().audioUnitBoxAdapter()}
    asCompositeCell(): Option<CompositeCell> {return Option.None}

    * labeledAudioOutputs(): Iterable<LabeledAudioOutput> {
        yield {address: this.address, label: this.labelField.getValue(), children: () => Option.None}
    }

    terminate(): void {this.#terminator.terminate()}
}
