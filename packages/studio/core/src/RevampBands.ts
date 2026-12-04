import {asInstanceOf} from "@opendaw/lib-std"
import {BooleanField, Float32Field, Int32Field, SchemaBox} from "@opendaw/lib-box"
import {PluginBoxes} from "@opendaw/studio-adapters"

// The bands of a Revamp plugin box by their schema names, for the studio features that write or read an EQ (Auto EQ,
// DAWproject)
export namespace RevampBands {
    export type Pass = {
        readonly enabled: BooleanField, readonly frequency: Float32Field, readonly order: Int32Field, readonly q: Float32Field
    }
    export type Shelf = { readonly enabled: BooleanField, readonly frequency: Float32Field, readonly gain: Float32Field }
    export type Bell = {
        readonly enabled: BooleanField, readonly frequency: Float32Field, readonly gain: Float32Field, readonly q: Float32Field
    }
    export type Bands = {
        readonly highPass: Pass, readonly lowShelf: Shelf, readonly lowBell: Bell, readonly midBell: Bell,
        readonly highBell: Bell, readonly highShelf: Shelf, readonly lowPass: Pass
    }

    export const BoxType = "RevampDeviceBox"

    export const of = (box: SchemaBox): Bands => {
        const enabled = (band: string) => asInstanceOf(PluginBoxes.fieldAt(box, `${band}.enabled`), BooleanField)
        const float = (band: string, name: string) => asInstanceOf(PluginBoxes.fieldAt(box, `${band}.${name}`), Float32Field)
        const pass = (band: string): Pass => ({
            enabled: enabled(band), frequency: float(band, "frequency"),
            order: asInstanceOf(PluginBoxes.fieldAt(box, `${band}.order`), Int32Field), q: float(band, "q")
        })
        const shelf = (band: string): Shelf => ({enabled: enabled(band), frequency: float(band, "frequency"), gain: float(band, "gain")})
        const bell = (band: string): Bell => ({...shelf(band), q: float(band, "q")})
        return {
            highPass: pass("highPass"), lowShelf: shelf("lowShelf"), lowBell: bell("lowBell"), midBell: bell("midBell"),
            highBell: bell("highBell"), highShelf: shelf("highShelf"), lowPass: pass("lowPass")
        }
    }
}
