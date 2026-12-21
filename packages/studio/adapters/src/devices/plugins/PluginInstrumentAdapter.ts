import {Option, UUID} from "@opendaw/lib-std"
import {Address, BooleanField, PointerField, SchemaBox, StringField} from "@opendaw/lib-box"
import {Pointers} from "@opendaw/studio-enums"
import {DeviceHost, Devices, InstrumentDeviceBoxAdapter} from "../../DeviceAdapter"
import {LabeledAudioOutput} from "../../LabeledAudioOutputsOwner"
import {BoxAdaptersContext} from "../../BoxAdaptersContext"
import {AudioUnitBoxAdapter} from "../../audio-unit/AudioUnitBoxAdapter"
import {TrackType} from "../../timeline/TrackType"
import {PluginBox, PluginFields} from "./PluginFields"
import {SchemaParameters} from "./SchemaParameters"
import {ParameterAdapterSet} from "../../ParameterAdapterSet"

// an instrument plugin: its parameters come from its schema, a placeholder (plugin missing) has none
export class PluginInstrumentAdapter implements InstrumentDeviceBoxAdapter {
    readonly type = "instrument"
    readonly accepts = "midi"
    readonly manualUrl: string

    readonly #context: BoxAdaptersContext
    readonly #box: PluginBox
    readonly #parametric: ParameterAdapterSet
    readonly parameters: SchemaParameters.Parameters

    constructor(context: BoxAdaptersContext, box: PluginBox) {
        this.#context = context
        this.#box = box
        this.manualUrl = PluginFields.manual(box)
        this.#parametric = new ParameterAdapterSet(context)
        this.parameters = box instanceof SchemaBox ? SchemaParameters.create(this.#parametric, box) : SchemaParameters.None
    }

    get box(): PluginBox {return this.#box}
    get uuid(): UUID.Bytes {return this.#box.address.uuid}
    get address(): Address {return this.#box.address}
    get labelField(): StringField {return PluginFields.label(this.#box)}
    get iconField(): StringField {return PluginFields.icon(this.#box)}
    get defaultTrackType(): TrackType {return TrackType.Notes}
    get enabledField(): BooleanField {return PluginFields.enabled(this.#box)}
    get minimizedField(): BooleanField {return PluginFields.minimized(this.#box)}
    get acceptsMidiEvents(): boolean {return true}
    get host(): PointerField<Pointers.InstrumentHost> {return PluginFields.host(this.#box)}

    deviceHost(): DeviceHost {
        return this.#context.boxAdapters.adapterFor(this.host.targetVertex.unwrap("no device-host").box, Devices.isHost)
    }

    audioUnitBoxAdapter(): AudioUnitBoxAdapter {return this.deviceHost().audioUnitBoxAdapter()}

    *labeledAudioOutputs(): Iterable<LabeledAudioOutput> {
        yield {address: this.address, label: this.labelField.getValue(), children: () => Option.None}
    }

    terminate(): void {this.#parametric.terminate()}
}
