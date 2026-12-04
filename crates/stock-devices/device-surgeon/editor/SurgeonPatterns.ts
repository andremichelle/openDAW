import {Func, int, Procedure, ValueMapping} from "@opendaw/lib-std"
import type {PointerTypes, PrimitiveField} from "@opendaw/lib-box"
import {Surgeon} from "./Surgeon"
import {SurgeonModel} from "./SurgeonModel"

type NumberField = PrimitiveField<number, PointerTypes>

// Surgeon's patterns: the live controls are the selected pattern, its stored values are only brought up to date when
// it is left. Every write happens inside the caller's edit.
export class SurgeonPatterns {
    readonly #live: Func<Surgeon.Spec, NumberField>
    readonly #mapping: Func<Surgeon.Spec, ValueMapping<number>>
    readonly #stored: (pattern: int, spec: Surgeon.Spec) => NumberField
    readonly #selected: NumberField
    readonly #switchTo: Procedure<int>

    constructor(live: Func<Surgeon.Spec, NumberField>,
                mapping: Func<Surgeon.Spec, ValueMapping<number>>,
                stored: (pattern: int, spec: Surgeon.Spec) => NumberField,
                selected: NumberField,
                switchTo: Procedure<int>) {
        this.#live = live
        this.#mapping = mapping
        this.#stored = stored
        this.#selected = selected
        this.#switchTo = switchTo
    }

    get selected(): int {return this.#selected.getValue()}

    liveModel(): SurgeonModel.Pattern {return Surgeon.modelOf(spec => this.#live(spec).getValue(), this.#mapping)}

    patternModel(pattern: int): SurgeonModel.Pattern {
        return pattern === this.selected
            ? this.liveModel() : Surgeon.modelOf(spec => this.#stored(pattern, spec).getValue(), this.#mapping)
    }

    // writes only the values of `specs` into the live controls
    writeLiveKeys(model: SurgeonModel.Pattern, specs: ReadonlyArray<Surgeon.Spec>): void {
        Surgeon.valuesOf(model, this.#mapping).filter(([spec]) => specs.includes(spec))
            .forEach(([spec, value]) => this.#live(spec).setValue(value))
    }

    writeLive(model: SurgeonModel.Pattern): void {this.writeLiveKeys(model, Surgeon.All)}

    writePattern(pattern: int, model: SurgeonModel.Pattern): void {
        if (pattern === this.selected) {return this.writeLive(model)}
        Surgeon.valuesOf(model, this.#mapping).forEach(([spec, value]) => this.#stored(pattern, spec).setValue(value))
    }

    // a pattern, or Surgeon.Off; the engine takes over at the next bar
    select(target: int): void {
        this.#switchTo(target)
        const left = this.selected
        if (target === Surgeon.Off || target === left) {return}
        Surgeon.All.forEach(spec => {
            const field = this.#live(spec)
            this.#stored(left, spec).setValue(field.getValue())
            field.setValue(this.#stored(target, spec).getValue())
        })
        this.#selected.setValue(target)
    }
}
