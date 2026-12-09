import {Option, UUID} from "@opendaw/lib-std"
import {Address, BooleanField, Int32Field, PointerField, SchemaBox, StringField} from "@opendaw/lib-box"
import {Pointers} from "@opendaw/studio-enums"
import {AudioEffectDeviceAdapter, DeviceHost, Devices} from "../../DeviceAdapter"
import {LabeledAudioOutput} from "../../LabeledAudioOutputsOwner"
import {BoxAdaptersContext} from "../../BoxAdaptersContext"
import {AudioUnitBoxAdapter} from "../../audio-unit/AudioUnitBoxAdapter"
import {PluginBox, PluginFields} from "./PluginFields"
import {SchemaParameters} from "./SchemaParameters"
import {ParameterAdapterSet} from "../../ParameterAdapterSet"

// an audio effect plugin: its parameters come from its schema, a placeholder (plugin missing) has none
export class PluginAudioEffectAdapter implements AudioEffectDeviceAdapter {
    readonly type = "audio-effect"
    readonly accepts = "audio"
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
    get indexField(): Int32Field {return PluginFields.index(this.#box)}
    get labelField(): StringField {return PluginFields.label(this.#box)}
    get enabledField(): BooleanField {return PluginFields.enabled(this.#box)}
    get minimizedField(): BooleanField {return PluginFields.minimized(this.#box)}
    get host(): PointerField<Pointers.AudioEffectHost> {return PluginFields.host(this.#box)}

    deviceHost(): DeviceHost {
        return this.#context.boxAdapters.adapterFor(this.host.targetVertex.unwrap("no device-host").box, Devices.isHost)
    }

    audioUnitBoxAdapter(): AudioUnitBoxAdapter {return this.deviceHost().audioUnitBoxAdapter()}

    *labeledAudioOutputs(): Iterable<LabeledAudioOutput> {
        yield {address: this.address, label: this.labelField.getValue(), children: () => Option.None}
    }

    terminate(): void {this.#parametric.terminate()}
}
