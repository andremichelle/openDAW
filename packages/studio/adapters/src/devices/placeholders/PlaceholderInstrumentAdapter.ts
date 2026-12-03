import {Option, UUID} from "@opendaw/lib-std"
import {Address, BooleanField, PlaceholderBox, PointerField, StringField} from "@opendaw/lib-box"
import {Pointers} from "@opendaw/studio-enums"
import {DeviceHost, Devices, InstrumentDeviceBoxAdapter} from "../../DeviceAdapter"
import {LabeledAudioOutput} from "../../LabeledAudioOutputsOwner"
import {BoxAdaptersContext} from "../../BoxAdaptersContext"
import {AudioUnitBoxAdapter} from "../../audio-unit/AudioUnitBoxAdapter"
import {TrackType} from "../../timeline/TrackType"
import {PlaceholderFields} from "./PlaceholderFields"

// an instrument whose plugin is missing: its unit stays, the engine plays it silent
export class PlaceholderInstrumentAdapter implements InstrumentDeviceBoxAdapter {
    readonly type = "instrument"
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
    get labelField(): StringField {return PlaceholderFields.label(this.#box)}
    get iconField(): StringField {return PlaceholderFields.icon(this.#box)}
    get defaultTrackType(): TrackType {return TrackType.Notes}
    get enabledField(): BooleanField {return PlaceholderFields.enabled(this.#box)}
    get minimizedField(): BooleanField {return PlaceholderFields.minimized(this.#box)}
    get acceptsMidiEvents(): boolean {return true}
    get host(): PointerField<Pointers.InstrumentHost> {return PlaceholderFields.host(this.#box)}

    deviceHost(): DeviceHost {
        return this.#context.boxAdapters.adapterFor(this.host.targetVertex.unwrap("no device-host").box, Devices.isHost)
    }

    audioUnitBoxAdapter(): AudioUnitBoxAdapter {return this.deviceHost().audioUnitBoxAdapter()}

    *labeledAudioOutputs(): Iterable<LabeledAudioOutput> {
        yield {address: this.address, label: this.labelField.getValue(), children: () => Option.None}
    }

    terminate(): void {}
}
