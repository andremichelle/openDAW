import {Exec, int, isDefined, MutableObservableValue, Optional, Terminable} from "@opendaw/lib-std"
import {createElement} from "@opendaw/lib-jsx"

import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {DefaultFactory} from "@opendaw/plugin-ui"
import {SamplerBoxes} from "./SamplerBoxes"
import {SamplerModulation} from "./SamplerModulation"
import {SamplerValueLabel} from "./SamplerValueLabel"

// The modulation slots of a Sampler: each a source, a target and an amount, added and removed by the user
export namespace SamplerModulationList {
    // a slot is hovered or left
    export interface Hover {
        (source: int, target: int, enabled: boolean): void
    }

    type Row = { readonly row: HTMLElement, readonly scope: PluginEditorContext.Scope }

    const PitchStep = 5 / 100 / SamplerModulation.PitchRange // five cents

    const isRate = (target: int): boolean =>
        target === SamplerModulation.Target.LfoARate || target === SamplerModulation.Target.LfoBRate

    // a typed amount in the unit the target shows: cents or semitones for pitch, octaves for a rate, percent else
    const parseAmount = (target: int, text: string): Optional<number> => {
        const value = SamplerValueLabel.numberIn(text)
        if (!isDefined(value)) {return undefined}
        if (target === SamplerModulation.Target.Pitch) {
            return (/st/i.test(text) ? value : value / 100) / SamplerModulation.PitchRange
        }
        if (isRate(target)) {return value / SamplerModulation.RateRange}
        return value / 100
    }

    const printAmount = (target: int, amount: number): SamplerValueLabel.Printed => {
        if (target === SamplerModulation.Target.Pitch) {
            const semitones = amount * SamplerModulation.PitchRange
            return Math.abs(semitones) < 1.0 ? [String(Math.round(semitones * 100)), "ct"] : [semitones.toFixed(1), "st"]
        }
        if (isRate(target)) {return [(amount * SamplerModulation.RateRange).toFixed(2), "oct"]}
        return [String(Math.round(amount * 100)), "%"]
    }

    // an integer field as the text of its index, written as one edit
    const editable = ({edit}: PluginEditorContext, field: PluginEditorContext.Value<number>): MutableObservableValue<string> => {
        const model: MutableObservableValue<string> = {
            getValue: () => String(field.getValue()),
            setValue: (value: string) => edit(() => field.setValue(parseInt(value))),
            subscribe: observer => field.subscribe(() => observer(model)),
            catchupAndSubscribe: observer => {
                observer(model)
                return model.subscribe(observer)
            }
        }
        return model
    }

    export const create = (context: PluginEditorContext, onHover: Hover): HTMLElement => {
        const {lifecycle, project, edit} = context
        const factory = DefaultFactory.of(context)
        const access = SamplerBoxes.accessOf(context)
        const add: HTMLElement = (
            <div className="add" onclick={() => edit(() => {
                const index = SamplerBoxes.modulations(access)
                    .reduce((highest, entry) => Math.max(highest, entry.index.getValue() + 1), 0)
                const created = context.boxes.append(SamplerBoxes.ModulationBox, SamplerBoxes.modulationsField(access))
                SamplerBoxes.modulation(access, created).index.setValue(index)
            })}>{factory.icon("Add")}</div>
        )
        const rows: HTMLElement = <div className="rows">{add}</div>
        const entries = new Map<PluginEditorContext.Box, Row>()
        const build = (slot: SamplerBoxes.Modulation): Row => {
            const scope = context.scope()
            const scoped = DefaultFactory.of(scope.context)
            const {source, target, amount} = slot
            const hover = (enabled: boolean): void => onHover(source.getValue(), target.getValue(), enabled)
            const names = (count: int): ReadonlyArray<string> => Array.from({length: count}, (_, index) => String(index))
            const chooser = (field: PluginEditorContext.Value<number>, labels: ReadonlyArray<string>): HTMLElement =>
                scoped.dropDown(editable(context, field), names(labels.length),
                    {label: value => labels[parseInt(value)] ?? "", color: "dark", activeColor: "gray"})
            const observe = (update: Exec): Terminable =>
                Terminable.many(amount.subscribe(() => update()), target.subscribe(() => update()))
            const row: HTMLElement = (
                <div className="slot" onpointerenter={() => hover(true)} onpointerleave={() => hover(false)}>
                    {chooser(source, SamplerModulation.SourceNames)}
                    {chooser(target, SamplerModulation.TargetNames)}
                    {scoped.valueLabel({
                        min: -1.0, max: 1.0,
                        step: target.getValue() === SamplerModulation.Target.Pitch ? PitchStep : 0.01,
                        print: value => printAmount(target.getValue(), value),
                        parse: text => parseAmount(target.getValue(), text),
                        get: () => amount.getValue(),
                        set: value => amount.setValue(value)
                    }, observe)}
                    <div className="remove" onclick={() => {
                        hover(false)
                        edit(() => slot.box.delete())
                    }}>{factory.icon("Close")}</div>
                </div>
            )
            return {row, scope}
        }
        const update = (): void => {
            const slots = SamplerBoxes.modulations(access)
            entries.forEach(({row, scope}, box) => {
                if (slots.some(slot => slot.box === box)) {return}
                scope.terminate()
                row.remove()
                entries.delete(box)
            })
            const order = slots.map(slot => {
                const entry = entries.get(slot.box) ?? build(slot)
                entries.set(slot.box, entry)
                return entry.row
            })
            if (order.some((row, index) => rows.children[index] !== row)) {order.forEach(row => rows.insertBefore(row, add))}
        }
        lifecycle.ownAll(
            project.subscribeToUpdates(update),
            {terminate: () => entries.forEach(({scope}) => scope.terminate())}
        )
        update()
        return (
            <div className="modulation">
                <div className="label">Source</div>
                <div className="label">Target</div>
                <div className="label">Amount</div>
                {rows}
            </div>
        )
    }
}
