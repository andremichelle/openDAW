import {UUID} from "@opendaw/lib-std"
import {Address, BooleanField, Int32Field, PointerField, SchemaBox, StringField} from "@opendaw/lib-box"
import {Pointers} from "@opendaw/studio-enums"
import {MidiEffectDeviceAdapter, DeviceHost, Devices} from "../../DeviceAdapter"
import {BoxAdaptersContext} from "../../BoxAdaptersContext"
import {AudioUnitBoxAdapter} from "../../audio-unit/AudioUnitBoxAdapter"
import {PluginBox, PluginFields} from "./PluginFields"
import {SchemaParameters} from "./SchemaParameters"
import {ParameterAdapterSet} from "../../ParameterAdapterSet"

// a midi effect plugin: its parameters come from its schema, a placeholder (plugin missing) has none
export class PluginMidiEffectAdapter implements MidiEffectDeviceAdapter {
    readonly type = "midi-effect"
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
    get indexField(): Int32Field {return PluginFields.index(this.#box)}
    get labelField(): StringField {return PluginFields.label(this.#box)}
    get enabledField(): BooleanField {return PluginFields.enabled(this.#box)}
    get minimizedField(): BooleanField {return PluginFields.minimized(this.#box)}
    get host(): PointerField<Pointers.MIDIEffectHost> {return PluginFields.host(this.#box)}

    deviceHost(): DeviceHost {
        return this.#context.boxAdapters.adapterFor(this.host.targetVertex.unwrap("no device-host").box, Devices.isHost)
    }

    audioUnitBoxAdapter(): AudioUnitBoxAdapter {return this.deviceHost().audioUnitBoxAdapter()}

    terminate(): void {this.#parametric.terminate()}
}
