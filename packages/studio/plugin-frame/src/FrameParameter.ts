import {
    ControlSource, ControlSourceListener, Notifier, Observer, Option, Optional, StringMapping, StringResult, Subscription, unitValue, ValueMapping,
    clamp, isDefined
} from "@opendaw/lib-std"
import {PointerTypes, PrimitiveField} from "@opendaw/lib-box"
import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {FrameProtocol} from "./FrameProtocol"

type Construct<T extends number | boolean> = {
    readonly field: PrimitiveField<T, PointerTypes>
    readonly valueMapping: ValueMapping<T>
    readonly stringMapping: StringMapping<T>
    readonly name: string
    readonly anchor: Optional<unitValue>
    readonly notePosition: (key: string, position: number) => void
}

// A parameter of the device in a frame: its value in the replica, its controlled value and sources sent by the studio
export class FrameParameter<T extends number | boolean> implements PluginEditorContext.Parameter<T> {
    readonly key: string
    readonly name: string
    readonly anchor: unitValue
    readonly valueMapping: ValueMapping<T>
    readonly stringMapping: StringMapping<T>
    readonly #field: PrimitiveField<T, PointerTypes>
    readonly #notifier: Notifier<FrameParameter<T>>
    readonly #sourceNotifier: Notifier<ReadonlyArray<ControlSource>>
    readonly #notePosition: (key: string, position: number) => void
    readonly #controlled: { value: Optional<unitValue>, sources: ReadonlyArray<ControlSource> }

    constructor({field, valueMapping, stringMapping, name, anchor, notePosition}: Construct<T>) {
        this.key = FrameProtocol.keyOf(field.address.fieldKeys)
        this.name = name
        this.anchor = anchor ?? 0.0
        this.valueMapping = valueMapping
        this.stringMapping = stringMapping
        this.#field = field
        this.#notifier = new Notifier()
        this.#sourceNotifier = new Notifier()
        this.#notePosition = notePosition
        this.#controlled = {value: undefined, sources: []}
        field.subscribe(() => this.#notifier.notify(this))
    }

    get field(): PrimitiveField<T, PointerTypes> {return this.#field}
    get sources(): ReadonlyArray<ControlSource> {return this.#controlled.sources}

    control(value: unitValue): void {
        this.#controlled.value = value
        this.#notifier.notify(this)
    }

    setSources(sources: ReadonlyArray<ControlSource>): void {
        this.#controlled.sources = sources
        this.#notifier.notify(this)
        this.#sourceNotifier.notify(sources)
    }

    catchupAndSubscribeControlSources(listener: ControlSourceListener): Subscription {
        const shown = new Set<ControlSource>()
        const sync = (current: ReadonlyArray<ControlSource>): void => {
            shown.forEach(source => {
                if (current.includes(source)) {return}
                shown.delete(source)
                listener.onControlSourceRemove(source)
            })
            current.forEach(source => {
                if (shown.has(source)) {return}
                shown.add(source)
                listener.onControlSourceAdd(source)
            })
        }
        sync(this.#controlled.sources)
        return this.#sourceNotifier.subscribe(sync)
    }

    getValue(): T {return this.#field.getValue()}
    setValue(value: T): void {this.setValueAt(value, Option.None)}
    setValueAt(value: T, position: Option<number>): void {
        if (value === this.getValue()) {return}
        this.#field.setValue(value)
        position.ifSome(at => this.#notePosition(this.key, at))
    }
    getUnitValue(): unitValue {return this.valueMapping.x(this.getValue())}
    setUnitValue(value: unitValue): void {this.setValue(this.valueMapping.y(value))}
    getControlledValue(): T {return this.valueMapping.y(this.getControlledUnitValue())}
    getControlledUnitValue(): unitValue {
        const controlled = this.#controlled.value
        return this.#controlled.sources.length > 0 && isDefined(controlled) ? controlled : this.getUnitValue()
    }
    getPrintValue(): Readonly<StringResult> {return this.stringMapping.x(this.getValue())}
    setPrintValue(text: string): void {
        const result = this.stringMapping.y(StringMapping.withDisplayUnit(text, this.getPrintValue().unit))
        if (result.type === "unitValue") {
            this.setUnitValue(clamp(result.value, 0.0, 1.0))
        } else if (result.type === "explicit") {
            this.setValue(this.valueMapping.clamp(result.value))
        }
    }
    subscribe(observer: Observer<FrameParameter<T>>): Subscription {return this.#notifier.subscribe(observer)}
    catchupAndSubscribe(observer: Observer<FrameParameter<T>>): Subscription {
        observer(this)
        return this.subscribe(observer)
    }
}
