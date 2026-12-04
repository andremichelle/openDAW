import {
    clamp, Notifier, Observer, Option, Procedure, Provider, StringMapping, StringResult, Subscription, unitValue, ValueMapping
} from "@opendaw/lib-std"
import type {GrooveMappings, PluginEditorContext} from "@opendaw/studio-adapters"

// A parameter of a groove in a frame: its values come from the studio, a change goes back as a unit value, `mark`
// tells whether it ends the undo step
export class FrameGrooveParameter implements PluginEditorContext.Parameter<number> {
    readonly name: string
    readonly anchor: unitValue
    readonly valueMapping: ValueMapping<number>
    readonly stringMapping: StringMapping<number>
    readonly #send: Procedure<{ readonly unit: unitValue, readonly mark: boolean }>
    readonly #mark: Provider<boolean>
    readonly #notifier: Notifier<FrameGrooveParameter>
    readonly #state: { unit: unitValue, controlled: unitValue }

    constructor(mapping: GrooveMappings.Mapping<number>,
                send: Procedure<{ readonly unit: unitValue, readonly mark: boolean }>,
                mark: Provider<boolean>) {
        this.name = mapping.name
        this.anchor = mapping.anchor ?? 0.0
        this.valueMapping = mapping.valueMapping
        this.stringMapping = mapping.stringMapping
        this.#send = send
        this.#mark = mark
        this.#notifier = new Notifier()
        this.#state = {unit: 0.0, controlled: 0.0}
    }

    // the studio's values
    update(unit: unitValue, controlled: unitValue): void {
        if (unit === this.#state.unit && controlled === this.#state.controlled) {return}
        this.#state.unit = unit
        this.#state.controlled = controlled
        this.#notifier.notify(this)
    }

    getValue(): number {return this.valueMapping.y(this.#state.unit)}
    setValue(value: number): void {this.setUnitValue(this.valueMapping.x(value))}
    setValueAt(value: number, _position: Option<number>): void {this.setValue(value)}
    getUnitValue(): unitValue {return this.#state.unit}
    setUnitValue(value: unitValue): void {
        const unit = clamp(value, 0.0, 1.0)
        this.update(unit, unit)
        this.#send({unit, mark: this.#mark()})
    }
    getControlledValue(): number {return this.valueMapping.y(this.#state.controlled)}
    getControlledUnitValue(): unitValue {return this.#state.controlled}
    getPrintValue(): Readonly<StringResult> {return this.stringMapping.x(this.getValue())}
    setPrintValue(text: string): void {
        const result = this.stringMapping.y(StringMapping.withDisplayUnit(text, this.getPrintValue().unit))
        if (result.type === "unitValue") {
            this.setUnitValue(clamp(result.value, 0.0, 1.0))
        } else if (result.type === "explicit") {
            this.setValue(this.valueMapping.clamp(result.value))
        }
    }
    subscribe(observer: Observer<FrameGrooveParameter>): Subscription {return this.#notifier.subscribe(observer)}
    catchupAndSubscribe(observer: Observer<FrameGrooveParameter>): Subscription {
        observer(this)
        return this.subscribe(observer)
    }
}
