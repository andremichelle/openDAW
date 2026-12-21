import {int, isDefined, panic} from "@opendaw/lib-std"
import type {PluginScriptContext} from "@opendaw/studio-adapters"

const PatternCount = 8

// Surgeon's script API (script.d.ts): the eight patterns, the selected one read and written through the live controls,
// a groove per pattern and select
export default (context: PluginScriptContext, facade: object): void => {
    const {box} = context
    const live = box.schema.class.fields[20]
    const names: ReadonlyArray<string> = live.type === "object"
        ? Object.values(live.class.fields).flatMap(field => field.type === "reserved" ? [] : [field.name.replace(/-([a-z0-9])/g,
            (_, char: string) => char.toUpperCase())])
        : panic("Surgeon has no live controls")
    const valuesOf = (prefix: string): Record<string, PluginScriptContext.Field> =>
        Object.fromEntries(names.map(name => [name, context.field(box, `${prefix}.${name}`)]))
    const liveValues = valuesOf("live")
    const stored = Array.from({length: PatternCount}, (_, index) => valuesOf(`patterns.${index}`))
    const selected = context.field(box, "pattern")
    const slot = context.field(box, "slot")
    // a value of the selected pattern is its live control
    const owners = new Map(stored.flatMap((pattern, index) =>
        Object.entries(pattern).map(([name, field]) => [field, [index, liveValues[name]] as const])))
    context.bind(facade, {patterns: stored}, field => {
        const owner = owners.get(field)
        return isDefined(owner) && owner[0] === selected.getValue() ? owner[1] : field
    })
    const patternIndex = (pattern: unknown, name: string): int => {
        if (typeof pattern !== "number" || !Number.isFinite(pattern)) {return panic(new TypeError(`${name}: expected a number`))}
        const index = Math.round(pattern)
        return index >= 0 && index < PatternCount ? index
            : panic(new RangeError(`${name}: ${index} must be in [0, ${PatternCount - 1}]`))
    }
    Object.defineProperty(facade, "pattern", {enumerable: true, get: () => selected.getValue()})
    Object.defineProperty(facade, "grooveOf", {
        value: (pattern: unknown): unknown => context.readGroove(box, `patterns.${patternIndex(pattern, "grooveOf")}.groove`)
    })
    Object.defineProperty(facade, "setGroove", {
        value: (pattern: unknown, groove: unknown): void =>
            context.writeGroove(box, `patterns.${patternIndex(pattern, "setGroove")}.groove`, groove)
    })
    Object.defineProperty(facade, "select", {
        value: (pattern: unknown): void => {
            const index = patternIndex(pattern, "select")
            context.edit(() => {
                const left = Number(selected.getValue())
                slot.setValue(index)
                if (index === left) {return}
                names.forEach(name => {
                    stored[left][name].setValue(liveValues[name].getValue())
                    liveValues[name].setValue(stored[index][name].getValue())
                })
                selected.setValue(index)
            })
        }
    })
}
