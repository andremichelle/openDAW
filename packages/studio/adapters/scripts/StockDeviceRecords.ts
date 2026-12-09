import {isDefined, panic, StringMapping, ValueMapping} from "@opendaw/lib-std"
import {Box, BoxGraph, PrimitiveValues} from "@opendaw/lib-box"
import {AutomatableParameterFieldAdapter} from "../src/AutomatableParameterFieldAdapter"
import {BoxAdaptersContext} from "../src/BoxAdaptersContext"
import {BoxAdapters} from "../src/BoxAdapters"
import {BoxAdapter} from "../src/BoxAdapter"
import {ParameterFieldAdapters} from "../src/ParameterFieldAdapters"

// How a device's parameters map, show and parse, recorded before it becomes a plugin and compared after
export namespace StockDeviceRecords {
    // a non-finite number is kept as its text, JSON has no Infinity or NaN
    export type Recorded = Exclude<PrimitiveValues, Readonly<Int8Array>> | Readonly<Int8Array>
    export type Sample = {
        readonly unit: number
        readonly value: Recorded
        readonly back: number | string
        readonly text: { readonly value: string, readonly unit: string }
        readonly parsed: unknown
    }
    export type Record = {
        readonly keys: string
        readonly name: string
        readonly anchor: number
        readonly samples: ReadonlyArray<Sample>
    }
    export type Live<T extends PrimitiveValues> = {
        readonly name: string
        readonly anchor?: number
        readonly valueMapping: ValueMapping<T>
        readonly stringMapping: StringMapping<T>
    }

    const UNITS = [0.0, 0.05, 0.1, 0.25, 0.333, 0.5, 0.667, 0.75, 0.9, 0.95, 1.0]

    // a context with just enough for adapters to wrap their parameters
    export const context = (graph: BoxGraph): BoxAdaptersContext & { readonly parameterFieldAdapters: ParameterFieldAdapters } => {
        const parameterFieldAdapters = new ParameterFieldAdapters()
        const self: BoxAdaptersContext & { readonly parameterFieldAdapters: ParameterFieldAdapters } = {
            get boxGraph() {return graph},
            get boxAdapters() {return adapters},
            get sampleManager() {return panic("unused")},
            get soundfontManager() {return panic("unused")},
            get rootBoxAdapter() {return panic("unused")},
            get timelineBoxAdapter() {return panic("unused")},
            get liveStreamReceiver() {return panic("unused")},
            get liveStreamBroadcaster() {return panic("unused")},
            get clipSequencing() {return panic("unused")},
            get parameterFieldAdapters() {return parameterFieldAdapters},
            get tempoMap() {return panic("unused")},
            get isMainThread() {return true},
            get isAudioContext() {return false},
            terminate: () => {}
        }
        const adapters: BoxAdapters = new BoxAdapters(self)
        return self
    }

    // the parameters the box's adapter wraps, in their order
    export const parameters = (context: ReturnType<typeof StockDeviceRecords.context>, box: Box): ReadonlyArray<AutomatableParameterFieldAdapter> => {
        context.boxAdapters.adapterFor(box, (adapter: BoxAdapter): adapter is BoxAdapter => isDefined(adapter))
        return context.parameterFieldAdapters.adapters()
            .filter(parameter => parameter.field.box === box)
            .toSorted((left, right) => left.field.address.fieldKeys.join("/").localeCompare(right.field.address.fieldKeys.join("/"), "en", {numeric: true}))
    }

    // the values a parameter takes across its range
    export const probes = <T extends PrimitiveValues>(parameter: Live<T>): ReadonlyArray<T> => UNITS.map(unit => parameter.valueMapping.y(unit))

    const finite = (value: PrimitiveValues): Recorded => typeof value === "number" && !Number.isFinite(value) ? String(value) : value

    const sampleOf = <T extends PrimitiveValues>(parameter: Live<T>, unit: number): Sample => {
        const value = parameter.valueMapping.y(unit)
        const text = parameter.stringMapping.x(value)
        const back = parameter.valueMapping.x(value)
        return {
            unit, value: finite(value), back: Number.isFinite(back) ? back : String(back), text: {value: text.value, unit: text.unit},
            parsed: JSON.parse(JSON.stringify(parameter.stringMapping.y(`${text.value}${text.unit}`), (_key, entry: unknown) =>
                typeof entry === "number" && !Number.isFinite(entry) ? String(entry) : entry))
        }
    }

    export const record = <T extends PrimitiveValues>(parameter: AutomatableParameterFieldAdapter<T>): Record => ({
        keys: parameter.field.address.fieldKeys.join("/"), name: parameter.name, anchor: parameter.anchor,
        samples: UNITS.map(unit => sampleOf(parameter, unit))
    })

    // what differs between a recorded parameter and a live one, empty when nothing does
    export const compare = <T extends PrimitiveValues>(recorded: Record, live: Live<T>): ReadonlyArray<string> => {
        const problems: Array<string> = []
        if (recorded.name !== live.name) {problems.push(`name '${live.name}' instead of '${recorded.name}'`)}
        if (recorded.anchor !== (live.anchor ?? 0.0)) {problems.push(`anchor ${live.anchor ?? 0.0} instead of ${recorded.anchor}`)}
        recorded.samples.forEach(sample => {
            const now = sampleOf(live, sample.unit)
            if (JSON.stringify(now.value) !== JSON.stringify(sample.value)) {problems.push(`value at ${sample.unit}: ${now.value} instead of ${sample.value}`)}
            if (now.back !== sample.back) {problems.push(`unit of ${String(sample.value)}: ${now.back} instead of ${sample.back}`)}
            if (now.text.value !== sample.text.value || now.text.unit !== sample.text.unit) {
                problems.push(`shows '${now.text.value}${now.text.unit}' instead of '${sample.text.value}${sample.text.unit}'`)
            }
            if (JSON.stringify(now.parsed) !== JSON.stringify(sample.parsed)) {
                problems.push(`parses '${sample.text.value}${sample.text.unit}' as ${JSON.stringify(now.parsed)} instead of ${JSON.stringify(sample.parsed)}`)
            }
        })
        return problems
    }
}
