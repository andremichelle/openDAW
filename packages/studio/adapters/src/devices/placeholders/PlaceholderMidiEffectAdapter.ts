import {UUID} from "@opendaw/lib-std"
import {Address, BooleanField, Int32Field, PlaceholderBox, PointerField, StringField} from "@opendaw/lib-box"
import {Pointers} from "@opendaw/studio-enums"
import {MidiEffectDeviceAdapter, DeviceHost, Devices} from "../../DeviceAdapter"
import {BoxAdaptersContext} from "../../BoxAdaptersContext"
import {AudioUnitBoxAdapter} from "../../audio-unit/AudioUnitBoxAdapter"
import {PlaceholderFields} from "./PlaceholderFields"

// a midi effect whose plugin is missing: it keeps its place in the chain, the engine skips it
export class PlaceholderMidiEffectAdapter implements MidiEffectDeviceAdapter {
    readonly type = "midi-effect"
    readonly accepts = "midi"
    readonly manualUrl = "manuals"

    readonly #context: BoxAdaptersContext
    readonly #box: PlaceholderBox

    constructor(context: BoxAdaptersContext, box: PlaceholderBox) {
        this.#context = context
        this.#box = box
    }

    get box(): PlaceholderBox {return this.#box}
    get uuid(): UUID.Bytes {return this.#box.address.uuid}
    get address(): Address {return this.#box.address}
    get indexField(): Int32Field {return PlaceholderFields.index(this.#box)}
    get labelField(): StringField {return PlaceholderFields.label(this.#box)}
    get enabledField(): BooleanField {return PlaceholderFields.enabled(this.#box)}
    get minimizedField(): BooleanField {return PlaceholderFields.minimized(this.#box)}
    get host(): PointerField<Pointers.MIDIEffectHost> {return PlaceholderFields.host(this.#box)}

    deviceHost(): DeviceHost {
        return this.#context.boxAdapters.adapterFor(this.host.targetVertex.unwrap("no device-host").box, Devices.isHost)
    }

    audioUnitBoxAdapter(): AudioUnitBoxAdapter {return this.deviceHost().audioUnitBoxAdapter()}

    terminate(): void {}
}
