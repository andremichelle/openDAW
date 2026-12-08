import {BooleanField, Box, PointerField, PointerTypes, StringField} from "@opendaw/lib-box"
import {InstrumentCompositeCellBox} from "@opendaw/studio-boxes"
import {InstrumentAudioUnit, Instruments, UnsupportedInstrument} from "../../Api"
import {Context} from "../Context"
import {Facade} from "../Common"
import {Facades} from "../Facades"
import {InstrumentCompositeLayerImpl} from "./Instruments"
import type {PluginFacades} from "./PluginFacades"

export type InstrumentDeviceBox = Box & {
    readonly host: PointerField<PointerTypes>
    readonly label: StringField<PointerTypes>
    readonly icon: StringField<PointerTypes>
    readonly enabled: BooleanField<PointerTypes>
    readonly minimized: BooleanField<PointerTypes>
}

export abstract class InstrumentFacade<B extends InstrumentDeviceBox = InstrumentDeviceBox> extends Facade<B> {
    abstract readonly key: keyof Instruments | UnsupportedInstrument["key"] | PluginFacades.AddedKey
    declare label: string
    declare icon: string
    declare enabled: boolean
    declare minimized: boolean

    protected constructor(context: Context, box: B) {
        super(context, box)
        this.bind({label: box.label, icon: box.icon, enabled: box.enabled, minimized: box.minimized})
    }

    get audioUnit(): InstrumentAudioUnit {return Facades.audioUnitOf(this.context, this.box) as InstrumentAudioUnit}

    remove(): void {
        const hostBox = this.box.host.targetVertex.unwrap("instrument has no host").box
        if (hostBox instanceof InstrumentCompositeCellBox) {
            InstrumentCompositeLayerImpl.wrap(this.context, hostBox).remove()
        } else {
            this.audioUnit.remove()
        }
    }
}
