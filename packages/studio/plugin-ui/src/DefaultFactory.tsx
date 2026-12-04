import valueCss from "./PluginValueLabel.sass?inline"
import toggleCss from "./PluginParameterToggle.sass?inline"
import sidechainCss from "./SidechainButton.sass?inline"
import {
    clamp, Color, Exec, Func, int, isAbsent, isDefined, MutableObservableValue, ObservableValue, Observer, Optional, Procedure,
    Provider, StringMapping, Subscription, unitValue, ValueGuide
} from "@opendaw/lib-std"
import {createElement} from "@opendaw/lib-jsx"
import {Html} from "@opendaw/lib-dom"
import {CanvasPainter} from "@opendaw/studio-core"
import {Colors, IconSymbol} from "@opendaw/studio-enums"
import {Icon} from "@opendaw/studio-icons"
import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {Button} from "./Button"
import {Checkbox} from "./Checkbox"
import {Column} from "./Column"
import {DropDown} from "./DropDown"
import {Edits} from "./Edits"
import {KnobFrame} from "./KnobFrame"
import {LabelKnob} from "./LabelKnob"
import {MenuButton} from "./MenuButton"
import {NumberInput} from "./NumberInput"
import {ParameterLabel} from "./ParameterLabel"
import {ParameterToggleButton} from "./ParameterToggleButton"
import {RadioGroup} from "./RadioGroup"
import {ValueLabel} from "./ValueLabel"
import {MarkerLength, VolumeSlider} from "./VolumeSlider"

const valueClass = Html.adoptStyleSheet(valueCss, "PluginValueLabel")
const toggleClass = Html.adoptStyleSheet(toggleCss, "PluginParameterToggle")
const sidechainClass = Html.adoptStyleSheet(sidechainCss, "SidechainButton")

type Parameter<T extends number | boolean> = PluginEditorContext.Parameter<T>
type Value<T extends number | boolean | string> = PluginEditorContext.Value<T>
type Pointer = PluginEditorContext.Pointer
type Choice = PluginEditorContext.Choice
type Canvas = PluginEditorContext.Canvas
type Display = PluginEditorContext.Display
type MenuEntry = PluginEditorContext.MenuEntry

// the house controls of an editor: drawn here, changed through the host's behaviour (context.ui)
export interface DefaultFactory {
    // `offset` moves the knob down by that many em, `guide` sets how dragging snaps
    knob(parameter: Parameter<number>, options?: {
        readonly anchor?: unitValue
        readonly offset?: number
        // the title above the knob, the parameter's name unless given
        readonly label?: string
        readonly color?: keyof typeof Colors
        readonly guide?: ValueGuide.Options
    }): HTMLElement
    toggle(parameter: Parameter<boolean>): HTMLElement
    // one of `choices` for a parameter, a field (one undo step) or a model writing itself, framed unless told not
    radioGroup(target: Parameter<number> | Parameter<boolean>
                   | Value<number> | Value<boolean>
                   | MutableObservableValue<number | boolean>, choices: ReadonlyArray<Choice>, options?: {
        readonly framed?: boolean
        // the choices side by side in one frame
        readonly landscape?: boolean
        readonly color?: keyof typeof Colors
        readonly activeColor?: keyof typeof Colors
        // a class of the plugin's stylesheet on the group
        readonly className?: string
    }): HTMLElement
    // a menu choosing an integer parameter's value by its `names` (index 0 the first), with its automation menu
    parameterDropDown(parameter: Parameter<number>, names: ReadonlyArray<string>): HTMLElement
    // a menu choosing the string field's (or model's) value from `values`, shown by `label`, framed unless told not or
    // coloured by `color` and `activeColor`
    dropDown(field: Value<string> | MutableObservableValue<string>, values: ReadonlyArray<string>,
             options?: {
                 readonly label?: Func<string, string>, readonly width?: string, readonly framed?: boolean
                 readonly color?: keyof typeof Colors, readonly activeColor?: keyof typeof Colors
             }): HTMLElement
    canvas(paint: Procedure<Canvas>): Display
    // one of the studio's icons by its name (IconSymbol), coloured by the CSS colour of its parent
    icon(name: string): HTMLElement
    // a parameter's framed value to drag, centred, without value flyout, with its automation menu unless told not
    // a boolean's label toggles on click, `menu` names a number's values to choose from
    parameterLabel(parameter: Parameter<number> | Parameter<boolean>, options?: {
        readonly align?: "center" | "end"
        readonly menu?: ReadonlyArray<string>
        readonly flyout?: boolean
        // false leaves out the automation and MIDI learn menu
        readonly automation?: boolean
        // how dragging snaps and how far it travels
        readonly guide?: ValueGuide.Options
    }): HTMLElement
    // a plain number, redrawn when `observe` notifies (one of `project.subscribeToUpdates`, for example)
    valueLabel(spec: PluginEditorContext.ValueLabel, observe: Func<Exec, Subscription>): HTMLElement
    choiceLabel(spec: PluginEditorContext.ChoiceLabel, observe: Func<Exec, Subscription>): HTMLElement
    // typed values are clamped to `min` and `max` or passed through `guard`, `maxChars` sets its width, `strings`
    // shows and reads them (a pattern from 1)
    numberInput(target: Value<number> | Parameter<number> | MutableObservableValue<number>,
                options?: {
                    readonly step?: number, readonly maxChars?: int, readonly min?: number, readonly max?: number
                    readonly guard?: Func<number, number>
                    readonly strings?: StringMapping<number>
                }): HTMLElement
    // a field or a parameter (with automation menu) as text or icon, with `title` a labelled control like a knob
    checkbox(target: Value<boolean> | Parameter<boolean> | MutableObservableValue<boolean>,
             content: string | { readonly icon: string, readonly label?: string },
             options?: {
                 readonly framed?: boolean
                 readonly color?: keyof typeof Colors
                 readonly activeColor?: keyof typeof Colors
                 readonly title?: string
                 readonly rows?: ReadonlyArray<number>
                 // false keeps the default cursor
                 readonly pointer?: boolean
                 readonly tooltip?: string
                 // a class of the plugin's stylesheet on the checkbox
                 readonly className?: string
             }): HTMLElement
    // the house framed button with text or an icon, `onClick` makes its own edit (context.edit)
    // with `framed: false` and an element as content a plain house button (the Sampler's Editor button)
    button(content: string | { readonly icon: string } | HTMLElement, onClick: Procedure<MouseEvent>,
           options?: {
               readonly color?: keyof typeof Colors, readonly activeColor?: keyof typeof Colors, readonly tooltip?: string
               readonly framed?: boolean, readonly pointer?: boolean
           }): HTMLElement
    // the house volume slider of a decibel parameter with its automation menu, markers long or short at a decibel
    volumeSlider(parameter: Parameter<number>,
                 options?: { readonly markers?: ReadonlyArray<{ readonly long: boolean, readonly decibel: number }> }): HTMLElement
    // the house column of a control: `title` above `content`, rows in em (the knob's by default)
    column(title: string, content: HTMLElement, options?: { readonly rows?: ReadonlyArray<number>, readonly color?: keyof typeof Colors }): HTMLElement
    // the house menu choosing the output a sidechain pointer listens to (a schema pointer of type "SideChain")
    sidechainButton(pointer: Pointer): HTMLElement
    // `colored: false` leaves the colours to the plugin's stylesheet, `pointer` shows the pointer cursor
    // `tinyTriangle` marks it a menu, `color`, `activeColor` and `tooltip` replace the house colours, `stretch` fills
    // its cell
    menuButton(label: HTMLElement, entries: Provider<ReadonlyArray<MenuEntry>>,
               options?: {
                   readonly colored?: boolean, readonly pointer?: boolean, readonly tinyTriangle?: boolean
                   readonly color?: keyof typeof Colors, readonly activeColor?: keyof typeof Colors
                   readonly tooltip?: string, readonly stretch?: boolean
               }): HTMLElement
    // a menu shown as a value label, its text redrawn when `observe` notifies
    valueMenu(text: Provider<string>, entries: Provider<ReadonlyArray<MenuEntry>>, observe: Func<Exec, Subscription>): HTMLElement
    // the groove a pointer field refers to: a menu choosing it, showing its name, `pointer` read again on `observe`
    grooveMenu(pointer: Provider<Pointer>, observe: Func<Exec, Subscription>): HTMLElement
    // the plugin's `label` opening the menu choosing the groove of `pointer`, the groove's name as its tooltip
    grooveButton(pointer: Provider<Pointer>, label: HTMLElement | string, options?: {
        readonly framed?: boolean, readonly color?: keyof typeof Colors, readonly tinyTriangle?: boolean
        readonly pointer?: boolean
    }): HTMLElement
}

export namespace DefaultFactory {
    // the rows of a knob's column in em: label, knob, value
    export const KnobRows: ReadonlyArray<number> = [0.625, 2, 0.625]

    const isBoolean = (parameter: Parameter<number> | Parameter<boolean>): parameter is Parameter<boolean> =>
        typeof parameter.getValue() === "boolean"

    const isBooleanValue = (value: Value<number> | Value<boolean>): value is Value<boolean> =>
        typeof value.getValue() === "boolean"

    const colorOf = (name: Optional<keyof typeof Colors>): Optional<Color> => isDefined(name) ? Colors[name] : undefined

    export const of = (context: PluginEditorContext): DefaultFactory => {
        const {lifecycle, ui, boxes, edit} = context
        const editing = Edits.of(context)
        // one undo step a change, the value with automation and modulation applied
        const parameterModel = <T extends number | boolean>(parameter: Parameter<T>): MutableObservableValue<T> => {
            const plain: ObservableValue<T> = {
                getValue: () => parameter.getValue(),
                subscribe: (observer: Observer<ObservableValue<T>>) => parameter.subscribe(() => observer(plain)),
                catchupAndSubscribe: (observer: Observer<ObservableValue<T>>) => parameter.catchupAndSubscribe(() => observer(plain))
            }
            const model: MutableObservableValue<T> = {
                getValue: () => parameter.getControlledValue(),
                setValue: (value: T) => edit(() => parameter.setValue(value)),
                subscribe: (observer: Observer<ObservableValue<T>>) => parameter.subscribe(() => observer(model)),
                catchupAndSubscribe: (observer: Observer<ObservableValue<T>>) => plain.catchupAndSubscribe(observer)
            }
            return model
        }
        // a change joins the previous undo step
        const valueModel = <T extends number | boolean | string>(owner: Value<T>): MutableObservableValue<T> => {
            const model: MutableObservableValue<T> = {
                getValue: () => owner.getValue(),
                setValue: (value: T) => edit(() => owner.setValue(value), false),
                subscribe: (observer: Observer<ObservableValue<T>>) => owner.subscribe(() => observer(model)),
                catchupAndSubscribe: (observer: Observer<ObservableValue<T>>) => owner.catchupAndSubscribe(observer)
            }
            return model
        }
        const styled = (element: HTMLElement): HTMLElement => {
            element.classList.add(valueClass)
            return element
        }
        const valueMenu = (text: Provider<string>, entries: Provider<ReadonlyArray<MenuEntry>>, observe: Func<Exec, Subscription>): HTMLElement => {
            const label: HTMLElement = <label className={Html.buildClassList("value", valueClass)}/>
            const show = (): void => {label.textContent = text()}
            lifecycle.own(observe(show))
            show()
            return (
                <MenuButton menu={button => ui.menu(button, entries)}
                            appearance={{color: Colors.gray, activeColor: Colors.bright}}>{label}</MenuButton>
            )
        }
        return {
            knob: (parameter, options) => {
                const dragged = ui.parameter(
                    <LabelKnob lifecycle={lifecycle} parameter={parameter} anchor={options?.anchor ?? parameter.anchor}/>,
                    parameter, {automation: false, flyout: false, guide: options?.guide})
                return ui.parameter(
                    <Column ems={KnobRows} color={colorOf(options?.color) ?? Colors.cream}
                            style={isDefined(options?.offset) ? {marginTop: `${options.offset}em`} : undefined}>
                        <h5>{options?.label ?? parameter.name}</h5>
                        <KnobFrame>{dragged}</KnobFrame>
                    </Column>, parameter, {change: false})
            },
            toggle: parameter => (<ParameterToggleButton lifecycle={lifecycle} editing={editing} parameter={parameter}/>),
            radioGroup: (target, choices, options) => {
                const appearance = options?.framed === false && options?.landscape !== true ? undefined : {
                    framed: options?.framed !== false, landscape: options?.landscape,
                    color: colorOf(options?.color), activeColor: colorOf(options?.activeColor)
                }
                const radio = <T extends number | boolean, >(model: MutableObservableValue<T>,
                                                              values: ReadonlyArray<{ value: T, label: string, tooltip?: string, icon?: string, element?: HTMLElement }>) => (
                    <RadioGroup lifecycle={lifecycle} appearance={appearance} model={model} className={options?.className}
                                elements={values.map(({value, label, tooltip, icon, element}) => ({
                                    value, tooltip, element: isDefined(element) ? element
                                        : isDefined(icon) ? <Icon symbol={IconSymbol.fromName(icon)}/> : (<span>{label}</span>)
                                }))}/>
                )
                const booleans = choices.flatMap(({value, label, tooltip, icon, element}) => typeof value === "boolean" ? [{value, label, tooltip, icon, element}] : [])
                const numbers = choices.flatMap(({value, label, tooltip, icon, element}) => typeof value === "number" ? [{value, label, tooltip, icon, element}] : [])
                if (ui.isParameter(target)) {
                    return isBoolean(target) ? radio(parameterModel(target), booleans) : radio(parameterModel(target), numbers)
                }
                if (ui.isValue(target)) {
                    return isBooleanValue(target) ? radio(valueModel(target), booleans) : radio(valueModel(target), numbers)
                }
                return radio(target, [...numbers, ...booleans])
            },
            parameterDropDown: (parameter, names) => {
                const owner = parameterModel(parameter)
                return ui.parameter(
                    <DropDown lifecycle={lifecycle} owner={owner} mapping={(index: int) => names[index]}
                              menu={button => ui.menu(button, () => names.map((name, index) => ({
                                  label: name, checked: index === owner.getValue(), selectable: true,
                                  action: () => owner.setValue(index)
                              })))}/>,
                    parameter, {change: false})
            },
            dropDown: (field, values, options) => {
                const owner = ui.isValue(field) ? valueModel(field) : field
                const mapping = options?.label ?? ((value: string) => value)
                return (
                    <DropDown lifecycle={lifecycle} owner={owner}
                              menu={button => ui.menu(button, () => values.map(value => ({
                                  label: mapping(value), checked: value === owner.getValue(), selectable: true,
                                  action: () => owner.setValue(value)
                              })))}
                              appearance={isDefined(options?.color) || isDefined(options?.activeColor)
                                  ? {color: colorOf(options?.color), activeColor: colorOf(options?.activeColor)}
                                  : options?.framed === false ? undefined
                                      : {framed: true, landscape: true, color: Colors.dark, activeColor: Colors.white}}
                              mapping={mapping}
                              width={options?.width}/>
                )
            },
            canvas: paint => {
                const element: HTMLCanvasElement = <canvas/>
                const painter = lifecycle.own(new CanvasPainter(element, ({context, devicePixelRatio, actualWidth, actualHeight}) =>
                    paint({context, devicePixelRatio, width: actualWidth, height: actualHeight})))
                return {element, update: painter.requestUpdate}
            },
            icon: name => (<Icon symbol={IconSymbol.fromName(name)}/>),
            parameterLabel: (parameter, options) => {
                const menu = options?.menu
                const shown: HTMLElement = <ParameterLabel lifecycle={lifecycle} parameter={parameter} framed={true}
                                                           classList={options?.align === "end" ? [] : ["center"]}/>
                const label: HTMLElement = isBoolean(parameter) ? (
                    <div className={toggleClass}
                         onclick={() => edit(() => parameter.setValue(!parameter.getValue()))}>{shown}</div>
                ) : isDefined(menu) ? (
                    <MenuButton menu={button => ui.menu(button, () => menu.map((name, index) => ({
                        label: name, checked: index === parameter.getValue(), action: () => edit(() => parameter.setValue(index))
                    })))} pointer>{shown}</MenuButton>
                ) : ui.parameter(shown, parameter, {automation: false, flyout: options?.flyout === true, guide: options?.guide})
                return options?.automation === false ? label : ui.parameter(label, parameter, {change: false})
            },
            valueLabel: (spec, observe) => styled(ValueLabel.create(lifecycle, editing, observe,
                {...spec, name: "", parse: spec.parse ?? ValueLabel.numberIn})),
            choiceLabel: ({names, get, set, available}, observe) => styled(ValueLabel.choice(lifecycle, observe,
                {names, get, set: index => edit(() => set(index)), available},
                button => ui.menu(button, () => available?.() === false
                    ? [{label: "Select a sample zone first", selectable: false}]
                    : names.map((name, index) => ({label: name, checked: index === get(), action: () => edit(() => set(index))}))))),
            numberInput: (target, options) => {
                const guard = options?.guard
                return (
                    <NumberInput lifecycle={lifecycle}
                                 model={ui.isParameter(target) ? parameterModel(target) : ui.isValue(target) ? valueModel(target) : target}
                                 step={options?.step} maxChars={options?.maxChars} mapper={options?.strings}
                                 guard={isDefined(guard) ? {guard} : isDefined(options?.min) || isDefined(options?.max)
                                     ? {guard: value => clamp(value, options?.min ?? -Infinity, options?.max ?? Infinity)} : undefined}/>
                )
            },
            checkbox: (target, content, options) => {
                const checkbox: HTMLElement = (
                    <Checkbox lifecycle={lifecycle}
                              className={options?.className}
                              model={ui.isParameter(target) ? parameterModel(target) : ui.isValue(target) ? valueModel(target) : target}
                              appearance={{
                                  framed: options?.framed ?? true, cursor: options?.pointer === false ? undefined : "pointer",
                                  color: colorOf(options?.color), activeColor: colorOf(options?.activeColor), tooltip: options?.tooltip
                              }}>
                        {typeof content === "string" ? <span>{content}</span> : <Icon symbol={IconSymbol.fromName(content.icon)}/>}
                        {typeof content === "string" || isAbsent(content.label) ? false : <span>{content.label}</span>}
                    </Checkbox>
                )
                const control: HTMLElement = isDefined(options?.title) ? (
                    <Column ems={options.rows ?? KnobRows} color={Colors.cream}>
                        <h5>{options.title}</h5>
                        {checkbox}
                    </Column>
                ) : checkbox
                return ui.isParameter(target) ? ui.parameter(control, target, {change: false}) : control
            },
            button: (content, onClick, options) => (
                <Button lifecycle={lifecycle} onClick={onClick}
                        appearance={{
                            framed: options?.framed ?? true, color: colorOf(options?.color), activeColor: colorOf(options?.activeColor),
                            cursor: options?.pointer === true ? "pointer" : undefined, tooltip: options?.tooltip
                        }}>
                    {typeof content === "string" ? content
                        : content instanceof HTMLElement ? content : <Icon symbol={IconSymbol.fromName(content.icon)}/>}
                </Button>
            ),
            volumeSlider: (parameter, options) => ui.parameter(
                <VolumeSlider lifecycle={lifecycle} editing={editing} parameter={parameter}
                              markers={options?.markers?.map(({long, decibel}) => ({
                                  length: long ? MarkerLength.Long : MarkerLength.Short, decibel
                              }))}/>, parameter, {change: false}),
            column: (title, content, options) => (
                <Column ems={options?.rows ?? KnobRows} color={Colors[options?.color ?? "cream"]}>
                    <h5>{title}</h5>
                    {content}
                </Column>
            ),
            menuButton: (label, entries, options) => (
                <MenuButton menu={button => ui.menu(button, entries)}
                            appearance={isDefined(options?.color) || isDefined(options?.activeColor)
                            || options?.tinyTriangle === true || isDefined(options?.tooltip)
                                ? {
                                    color: colorOf(options?.color), activeColor: colorOf(options?.activeColor),
                                    tinyTriangle: options?.tinyTriangle, tooltip: options?.tooltip
                                }
                                : options?.colored === false ? undefined : {color: Colors.gray, activeColor: Colors.bright}}
                            pointer={options?.pointer === true} stretch={options?.stretch}>{label}</MenuButton>
            ),
            valueMenu: (text, entries, observe) => valueMenu(text, entries, observe),
            grooveButton: (pointer, label, options) => (
                <MenuButton menu={button => ui.menu(button, () => ui.grooveEntries(pointer()))}
                            appearance={{
                                framed: options?.framed, tinyTriangle: options?.tinyTriangle, color: colorOf(options?.color),
                                tooltip: () => `Groove: ${ui.grooveName(pointer())}`
                            }}
                            pointer={options?.pointer === true}>{label}</MenuButton>
            ),
            grooveMenu: (pointer, observe) => valueMenu(() => ui.grooveName(pointer()), () => ui.grooveEntries(pointer()), observe),
            sidechainButton: pointer => (
                <MenuButton onInit={button => {
                    button.classList.add(sidechainClass)
                    pointer.catchupAndSubscribe(() => button.classList.toggle("has-source", isDefined(boxes.targetOf(pointer))))
                }} menu={button => ui.menu(button, () => [
                    ...isDefined(boxes.targetOf(pointer))
                        ? [{label: "Remove Sidechain", action: () => edit(() => pointer.defer())}] : [],
                    ...ui.sidechainEntries(pointer)
                ])} appearance={{tinyTriangle: true}}>Sidechain</MenuButton>
            )
        }
    }
}
