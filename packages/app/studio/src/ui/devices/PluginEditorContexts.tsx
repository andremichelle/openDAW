import css from "./PluginEditorContexts.sass?inline"
import grooveEditorCss from "./PluginGrooveEditor.sass?inline"
import toggleCss from "./PluginParameterToggle.sass?inline"
import {
    asInstanceOf,
    clamp,
    EmptyExec,
    Exec,
    isAbsent,
    Func,
    isDefined,
    Lifecycle,
    MutableObservableValue,
    Option,
    Optional,
    panic,
    Procedure,
    Provider,
    RuntimeNotifier,
    Subscription,
    Terminable,
    Terminator,
    UUID
} from "@opendaw/lib-std"
import {Clipboard, deferNextFrame, Events, Html, ShortcutDefinitions, ShortcutManager} from "@opendaw/lib-dom"
import {createElement} from "@opendaw/lib-jsx"
import {
    BooleanField,
    Box,
    DeviceSchemaBox,
    Field,
    InstrumentDeviceSchemaBox,
    Float32Field,
    Int32Field,
    PointerField,
    PointerTypes,
    PrimitiveField,
    SchemaBox,
    StringField
} from "@opendaw/lib-box"
import {
    AudioBusBoxAdapter, AutomatableParameterFieldAdapter, NoteStreamReceiver, DeviceBoxUtils, DeviceHost, Grooves, InstrumentFactories, PresetEncoder, NoteLifeCycle, PluginBoxes, PluginCatalogue, PluginDeviceAdapter, PluginDevices, PluginEditorContext,
    SchemaParameters, TrackType, InstrumentCompositeCellBoxAdapter} from "@opendaw/studio-adapters"
import {
    CanvasPainter,
    ClipboardEntry,
    ClipboardManager,
    ContextMenu,
    MenuItem,
    PluginPackages,
    PresetStorage
} from "@opendaw/studio-core"
import {AudioFileBox, NoteClipBox, NoteEventBox, NoteEventCollectionBox, NoteRegionBox} from "@opendaw/studio-boxes"
import {Dialog} from "@/ui/components/Dialog"
import {PluginServices} from "@/ui/devices/PluginServices"
import {PluginWindows} from "@/ui/devices/PluginWindows"
import {DragAndDrop} from "@/ui/DragAndDrop"
import {AnyDragData, DragSample} from "@/ui/AnyDragData"
import {SoundfontImport} from "@/ui/browse/SoundfontImport"
import {Colors, IconSymbol, Pointers} from "@opendaw/studio-enums"
import {StudioService} from "@/service/StudioService"
import {ControlBuilder} from "@/ui/devices/ControlBuilder"
import {ParameterToggleButton} from "@/ui/devices/ParameterToggleButton"
import {RadioGroup} from "@/ui/components/RadioGroup"
import {EditWrapper} from "@/ui/wrapper/EditWrapper"
import {DisplayPaint} from "@/ui/devices/DisplayPaint"
import {DropDown} from "@/ui/composite/DropDown"
import {AutomationControl} from "@/ui/components/AutomationControl"
import {RelativeUnitValueDragging} from "@/ui/wrapper/RelativeUnitValueDragging"
import {ParameterLabel} from "@/ui/components/ParameterLabel"
import {ValueLabel} from "@/ui/devices/ValueLabel"
import {NumberInput} from "@/ui/components/NumberInput"
import {Checkbox} from "@/ui/components/Checkbox"
import {MenuButton} from "@/ui/components/MenuButton"
import {MenuToggle} from "@/ui/components/MenuToggle"
import {Menu} from "@/ui/components/Menu"
import {Layers} from "@/ui/surface/Layers"
import {TextTooltip} from "@/ui/surface/TextTooltip"
import {GrooveMenus} from "@/ui/grooves/GrooveMenus"
import {PatternSwitch} from "@/ui/devices/PatternSwitch"
import {PatternClipboard} from "@/ui/devices/PatternClipboard"
import {SampleDropZone} from "@/ui/devices/SampleDropZone"
import {GrooveEditor} from "@/ui/grooves/GrooveEditor"
import {SampleLibraryMenu} from "@/ui/devices/SampleLibraryMenu"
import {resolveSidechainLabel, SidechainButton, SidechainSource, sidechainSources} from "@/ui/devices/SidechainButton"
import {PluginShortcuts} from "@/ui/devices/PluginShortcuts"
import {PluginEditorMenus} from "@/ui/devices/PluginEditorMenus"
import {Fonts} from "@/ui/Fonts"
import {MarkerLength, VolumeSlider} from "@/ui/components/VolumeSlider"
import {Column} from "@/ui/devices/Column"
import {LKR} from "@/ui/devices/constants"
import {Icon} from "@/ui/components/Icon"
import {Button} from "@/ui/components/Button"
import {WasmWorker} from "@opendaw/lib-wasm-worker"
import WasmWorkerUrl from "@opendaw/lib-wasm-worker/worker.js?worker&url"
import {EditorWorkers} from "@/ui/devices/EditorWorkers"
import {FloatingTextInput} from "@/ui/components/FloatingTextInput"
import {Surface} from "@/ui/surface/Surface"
import {SampleSelector, SampleSelectStrategy} from "@/ui/devices/SampleSelector"
import {AudioFileBoxAdapter} from "@opendaw/studio-adapters"
import {PeaksPainter} from "@opendaw/lib-fusion"
import {NamModelControls} from "@/ui/devices/audio-effects/NeuralAmp/NamModelControls"
import {SoundfontControls} from "@/ui/devices/instruments/Soundfont/SoundfontControls"

const valueClass = Html.adoptStyleSheet(css, "PluginValueLabel")
const grooveEditorClass = Html.adoptStyleSheet(grooveEditorCss, "PluginGrooveEditor")
const toggleClass = Html.adoptStyleSheet(toggleCss, "PluginParameterToggle")
const isBooleanParameter = (parameter: AutomatableParameterFieldAdapter<number> | AutomatableParameterFieldAdapter<boolean>): parameter is AutomatableParameterFieldAdapter<boolean> =>
    typeof parameter.getValue() === "boolean"

const isGroove = (pointer: PointerField): pointer is PointerField<Pointers.Groove> => pointer.pointerType === Pointers.Groove

// The host's side of the plugin framework: the context a plugin's editor draws its controls area with, built on the
// house components (plans/opendaw-plugin-fold.md, section 3).
export namespace PluginEditorContexts {
    export const create = (lifecycle: Lifecycle, service: StudioService, adapter: PluginDeviceAdapter,
                           box: DeviceSchemaBox, deviceHost: DeviceHost,
                           menu: { readonly first: Array<Procedure<MenuItem>>, readonly last: Array<Procedure<MenuItem>> },
                           header?: Array<HTMLElement>): PluginEditorContext => {
        const {project} = service
        const {editing, midiLearning, engine, boxGraph, liveStreamReceiver, api} = project
        const unit = () => deviceHost.audioUnitBoxAdapter()
        const shortcuts = (): ShortcutDefinitions => PluginShortcuts.of(box.name).unwrap(`${box.name} declares no shortcuts`)
        const shortcutOf = (id: string): Optional<ReadonlyArray<string>> =>
            PluginShortcuts.of(box.name).mapOr(definitions => definitions[id]?.shortcut.format(), undefined)
        const ownTypes = PluginPackages.byBoxType(box.name).mapOr(({manifest: {boxes}}) =>
            (boxes ?? []).map(({class: {name}}) => name), [])
        const subscribeToUpdates = (observer: Exec): Subscription => {
            const deferred = deferNextFrame(observer)
            const subscription = boxGraph.subscribeToAllUpdates({onUpdate: () => deferred.request()})
            return {terminate: () => {
                subscription.terminate()
                deferred.terminate()
            }}
        }
        const services = PluginServices.create(service)
        // the unit's note stream, made when an editor first asks
        const noteStream: { receiver: Option<NoteStreamReceiver> } = {receiver: Option.None}
        const notes = (): NoteStreamReceiver => noteStream.receiver.unwrapOrElse(() => {
            const receiver = lifecycle.own(new NoteStreamReceiver(liveStreamReceiver, unit().address))
            noteStream.receiver = Option.wrap(receiver)
            return receiver
        })
        const formatOf = <T, >(type: string, valid: PluginEditorContext.Valid<T>): PatternClipboard.Format<T> => ({type, valid})
        const ownerOf = (owner: Optional<PluginEditorContext.Box>): SchemaBox => !isDefined(owner) ? box
            : owner instanceof SchemaBox && (owner === box || ownTypes.includes(owner.name)) ? owner : panic(`${owner.name} is no box of this plugin`)
        const fieldOf = (name: string, owner: Optional<PluginEditorContext.Box>): Field => PluginBoxes.fieldAt(ownerOf(owner), name)
        const numberOf = (parameter: PluginEditorContext.Parameter<number>): AutomatableParameterFieldAdapter<number> =>
            parameter instanceof AutomatableParameterFieldAdapter ? parameter : panic(`'${parameter.name}' is no parameter of ${box.name}`)
        const booleanOf = (parameter: PluginEditorContext.Parameter<boolean>): AutomatableParameterFieldAdapter<boolean> =>
            parameter instanceof AutomatableParameterFieldAdapter ? parameter : panic(`'${parameter.name}' is no parameter of ${box.name}`)
        const parameterOf = (parameter: PluginEditorContext.Parameter<number> | PluginEditorContext.Parameter<boolean>)
            : AutomatableParameterFieldAdapter<number> | AutomatableParameterFieldAdapter<boolean> =>
            parameter instanceof AutomatableParameterFieldAdapter ? parameter : panic(`'${parameter.name}' is no parameter of ${box.name}`)
        const pointerOf = (pointer: PluginEditorContext.Pointer): PointerField =>
            pointer instanceof PointerField ? pointer : panic(`'${pointer.fieldName}' is no pointer of ${box.name}`)
        const sideChainOf = (pointer: PluginEditorContext.Pointer) => {
            const field = pointerOf(pointer)
            return PluginDevices.isSideChain(field) ? field : panic(`${box.name}: '${field.fieldName}' is no sidechain pointer`)
        }
        const audioFilePointerOf = (pointer: PluginEditorContext.Pointer) => {
            const field = pointerOf(pointer)
            return PluginDevices.isAudioFile(field) ? field : panic(`${box.name}: '${field.fieldName}' is no audio file pointer`)
        }
        const soundfontPointerOf = (pointer: PluginEditorContext.Pointer) => {
            const field = pointerOf(pointer)
            return PluginDevices.isSoundfontFile(field) ? field : panic(`${box.name}: '${field.fieldName}' is no soundfont pointer`)
        }
        const modelPointerOf = (pointer: PluginEditorContext.Pointer) => {
            const field = pointerOf(pointer)
            return PluginDevices.isNeuralAmpModel(field) ? field : panic(`${box.name}: '${field.fieldName}' is no model pointer`)
        }
        const grooveOf = (pointer: PluginEditorContext.Pointer): PointerField<Pointers.Groove> => {
            const field = pointerOf(pointer)
            return isGroove(field) ? field : panic(`${field.fieldName} points at no groove`)
        }
        const numberField = (name: string, owner: Optional<PluginEditorContext.Box>): PrimitiveField<number, PointerTypes> => {
            const field = fieldOf(name, owner)
            return field instanceof Int32Field || field instanceof Float32Field ? field : panic(`'${name}' is no number field`)
        }
        const audioFileOf = (pointer: PluginEditorContext.Pointer): Option<AudioFileBoxAdapter> => pointerOf(pointer).targetVertex
            .flatMap(({box: target}) => target instanceof AudioFileBox
                ? Option.wrap(project.boxAdapters.adapterFor(target, AudioFileBoxAdapter)) : Option.None)
        const valueMenu = (text: Provider<string>, root: MenuItem, observe: Func<Exec, Subscription>): HTMLElement => {
            const label: HTMLElement = <label className={Html.buildClassList("value", valueClass)}/>
            const show = (): void => {label.textContent = text()}
            lifecycle.own(observe(show))
            show()
            return (<MenuButton root={root} appearance={{color: Colors.gray, activeColor: Colors.bright}}>{label}</MenuButton>)
        }
        const flipOnClick = (element: HTMLElement, parameter: AutomatableParameterFieldAdapter<boolean>): HTMLElement => {
            lifecycle.own(Events.subscribe(element, "click", () => editing.modify(() => parameter.setValue(!parameter.getValue()))))
            return element
        }
        const styled = (element: HTMLElement): HTMLElement => {
            element.classList.add(valueClass)
            return element
        }
        return {
            lifecycle,
            box,
            parameters: {
                number: path => SchemaParameters.knobOf(adapter.parameters, PluginBoxes.fieldAt(box, path)),
                boolean: path => SchemaParameters.toggleOf(adapter.parameters, PluginBoxes.fieldAt(box, path)),
                key: path => PluginBoxes.fieldAt(box, path).address.fieldKeys[0]
            },
            fields: {
                number: numberField,
                boolean: (name, owner) => asInstanceOf(fieldOf(name, owner), BooleanField),
                string: (name, owner) => asInstanceOf(fieldOf(name, owner), StringField),
                pointer: (path, owner) => asInstanceOf(fieldOf(path, owner), PointerField)
            },
            ui: {
                knob: (parameter, options) => ControlBuilder.createKnob({
                    lifecycle, editing, midiLearning, adapter, parameter: numberOf(parameter), anchor: options?.anchor ?? parameter.anchor, options: options?.guide,
                    label: options?.label, color: isDefined(options?.color) ? Colors[options.color] : undefined,
                    style: isDefined(options?.offset) ? {marginTop: `${options.offset}em`} : undefined
                }),
                toggle: parameter => (
                    <ParameterToggleButton lifecycle={lifecycle} editing={editing} parameter={booleanOf(parameter)}/>
                ),
                radioGroup: (target, choices, options) => {
                    const appearance = options?.framed === false && options?.landscape !== true ? undefined : {
                        framed: options?.framed !== false, landscape: options?.landscape,
                        color: isDefined(options?.color) ? Colors[options.color] : undefined,
                        activeColor: isDefined(options?.activeColor) ? Colors[options.activeColor] : undefined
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
                    if (target instanceof AutomatableParameterFieldAdapter) {
                        return isBooleanParameter(target)
                            ? radio(EditWrapper.forAutomatableParameter(editing, target), booleans)
                            : radio(EditWrapper.forAutomatableParameter(editing, target), numbers)
                    }
                    if (target instanceof BooleanField) {return radio(EditWrapper.forValue(editing, target), booleans)}
                    if (target instanceof Int32Field || target instanceof Float32Field) {return radio(EditWrapper.forValue(editing, target), numbers)}
                    return radio(target, [...numbers, ...booleans])
                },
                parameterDropDown: (parameterProxy, names) => {
                    const parameter = numberOf(parameterProxy)
                    return (
                        <AutomationControl lifecycle={lifecycle} editing={editing} midiLearning={midiLearning}
                                           tracks={unit().tracks} parameter={parameter}>
                            <DropDown lifecycle={lifecycle} owner={EditWrapper.forAutomatableParameter(editing, parameter)}
                                      provider={() => names.map((_, index) => index)} mapping={index => names[index]}/>
                        </AutomationControl>
                    )
                },
                dropDown: (field, values, options) => (
                    <DropDown lifecycle={lifecycle}
                              owner={field instanceof StringField ? EditWrapper.forValue(editing, field) : field}
                              provider={() => values}
                              appearance={isDefined(options?.color) || isDefined(options?.activeColor)
                                  ? {
                                      color: isDefined(options?.color) ? Colors[options.color] : undefined,
                                      activeColor: isDefined(options?.activeColor) ? Colors[options.activeColor] : undefined
                                  }
                                  : options?.framed === false ? undefined
                                      : {framed: true, landscape: true, color: Colors.dark, activeColor: Colors.white}}
                              mapping={options?.label ?? (value => value)}
                              width={options?.width}/>
                ),
                canvas: paint => {
                    const element: HTMLCanvasElement = <canvas/>
                    const painter = lifecycle.own(new CanvasPainter(element, ({context, devicePixelRatio, actualWidth, actualHeight}) =>
                        paint({context, devicePixelRatio, width: actualWidth, height: actualHeight})))
                    return {element, update: painter.requestUpdate}
                },
                icon: name => (<Icon symbol={IconSymbol.fromName(name)}/>),
                parameterLabel: (parameterProxy, options) => {
                    const parameter = parameterOf(parameterProxy)
                    const menu = options?.menu
                    const shown: HTMLElement = <ParameterLabel lifecycle={lifecycle} parameter={parameter} framed={true}
                                                               classList={options?.align === "end" ? [] : ["center"]}/>
                    const label: HTMLElement = isBooleanParameter(parameter) ? (
                        <div className={toggleClass}
                             onclick={() => editing.modify(() => parameter.setValue(!parameter.getValue()))}>{shown}</div>
                    ) : isDefined(menu) ? (
                        <MenuButton root={MenuItem.root().setRuntimeChildrenProcedure(parent => parent.addMenuItem(
                            ...menu.map((name, index) => MenuItem.default({label: name, checked: index === parameter.getValue()})
                                .setTriggerProcedure(() => editing.modify(() => parameter.setValue(index))))))}
                                    pointer>{shown}</MenuButton>
                    ) : (
                        <RelativeUnitValueDragging lifecycle={lifecycle} editing={editing} parameter={parameter}
                                                   supressValueFlyout={options?.flyout !== true} options={options?.guide}>
                            {shown}
                        </RelativeUnitValueDragging>
                    )
                    return options?.automation === false ? label : (
                        <AutomationControl lifecycle={lifecycle} editing={editing} midiLearning={midiLearning}
                                           tracks={unit().tracks} parameter={parameter}>{label}</AutomationControl>
                    )
                },
                valueLabel: (spec, observe) => styled(ValueLabel.create(lifecycle, editing, observe,
                    {...spec, name: "", parse: spec.parse ?? ValueLabel.numberIn})),
                choiceLabel: ({names, get, set, available}, observe) => styled(ValueLabel.choice(lifecycle, observe,
                    {names, get, set: index => editing.modify(() => set(index)), available})),
                numberInput: (target, options) => {
                    const guard = options?.guard
                    return (
                        <NumberInput lifecycle={lifecycle}
                                     model={target instanceof AutomatableParameterFieldAdapter ? EditWrapper.forAutomatableParameter(editing, target)
                                         : target instanceof Int32Field || target instanceof Float32Field ? EditWrapper.forValue(editing, target) : target}
                                     step={options?.step} maxChars={options?.maxChars} mapper={options?.strings}
                                     guard={isDefined(guard) ? {guard} : isDefined(options?.min) || isDefined(options?.max)
                                         ? {guard: value => clamp(value, options?.min ?? -Infinity, options?.max ?? Infinity)} : undefined}/>
                    )
                },
                checkbox: (target, content, options) => {
                    const automatable = target instanceof AutomatableParameterFieldAdapter
                    const checkbox: HTMLElement = (
                        <Checkbox lifecycle={lifecycle}
                                  className={options?.className}
                                  model={automatable ? EditWrapper.forAutomatableParameter(editing, target)
                                      : target instanceof BooleanField ? EditWrapper.forValue(editing, target) : target}
                                  appearance={{
                                      framed: options?.framed ?? true, cursor: options?.pointer === false ? undefined : "pointer",
                                      color: isDefined(options?.color) ? Colors[options.color] : undefined,
                                      activeColor: isDefined(options?.activeColor) ? Colors[options.activeColor] : undefined,
                                      tooltip: options?.tooltip
                                  }}>
                            {typeof content === "string" ? <span>{content}</span> : <Icon symbol={IconSymbol.fromName(content.icon)}/>}
                            {typeof content === "string" || isAbsent(content.label) ? false : <span>{content.label}</span>}
                        </Checkbox>
                    )
                    const control: HTMLElement = isDefined(options?.title) ? (
                        <Column ems={options.rows ?? LKR} color={Colors.cream}>
                            <h5>{options.title}</h5>
                            {checkbox}
                        </Column>
                    ) : checkbox
                    return automatable ? (
                        <AutomationControl lifecycle={lifecycle} editing={editing} midiLearning={midiLearning}
                                           tracks={unit().tracks} parameter={target}>{control}</AutomationControl>
                    ) : control
                },
                button: (content, onClick, options) => (
                    <Button lifecycle={lifecycle} onClick={onClick}
                            appearance={{
                                framed: options?.framed ?? true, color: isDefined(options?.color) ? Colors[options.color] : undefined,
                                activeColor: isDefined(options?.activeColor) ? Colors[options.activeColor] : undefined,
                                cursor: options?.pointer === true ? "pointer" : undefined, tooltip: options?.tooltip
                            }}>
                        {typeof content === "string" ? content
                            : content instanceof HTMLElement ? content : <Icon symbol={IconSymbol.fromName(content.icon)}/>}
                    </Button>
                ),
                openMenu: (anchor, entries) => {
                    const rect = anchor.getBoundingClientRect()
                    const menu = Menu.create(PluginEditorMenus.rootOf(() => entries, shortcutOf))
                    menu.moveTo(rect.left, rect.bottom + Menu.Padding)
                    menu.attach(Layers.get(anchor).flyout)
                },
                sidechainEntries: (pointer, select) => {
                    const sideChain = sideChainOf(pointer)
                    const entryOf = (source: SidechainSource): PluginEditorContext.MenuEntry => {
                        switch (source.type) {
                            case "header": return {label: source.label, header: {icon: "OpenDAW", color: source.color}}
                            case "group": return {label: source.label, children: () => source.children().map(entryOf)}
                            case "source": return {
                                label: source.label, checked: sideChain.targetAddress.mapOr(other => other.equals(source.address), false),
                                action: () => editing.modify(() => {
                                    select?.()
                                    sideChain.targetAddress = Option.wrap(source.address)
                                })
                            }
                        }
                    }
                    return sidechainSources(project.rootBoxAdapter, deviceHost).map(entryOf)
                },
                sidechainButton: pointer => (
                    <SidechainButton sideChain={sideChainOf(pointer)} rootBoxAdapter={project.rootBoxAdapter} deviceHost={deviceHost} editing={editing}/>
                ),
                volumeSlider: (parameterProxy, options) => {
                    const parameter = numberOf(parameterProxy)
                    return (
                        <AutomationControl lifecycle={lifecycle} editing={editing} midiLearning={midiLearning}
                                           tracks={unit().tracks} parameter={parameter}>
                            <VolumeSlider lifecycle={lifecycle} editing={editing} parameter={parameter}
                                          markers={options?.markers?.map(({long, decibel}) => ({
                                              length: long ? MarkerLength.Long : MarkerLength.Short, decibel
                                          }))}/>
                        </AutomationControl>
                    )
                },
                column: (title, content, options) => (
                    <Column ems={options?.rows ?? LKR} color={Colors[options?.color ?? "cream"]}>
                        <h5>{title}</h5>
                        {content}
                    </Column>
                ),
                soundfont: (file, presetIndex) => SoundfontControls.create(lifecycle, service, boxGraph, editing,
                    soundfontPointerOf(file),
                    presetIndex instanceof Int32Field ? presetIndex : panic(`${box.name}: '${presetIndex.fieldName}' is no integer field`)),
                neuralAmpModel: pointer => NamModelControls.create(lifecycle, boxGraph, editing,
                    modelPointerOf(pointer)),
                sampleTarget: (pointer, {drop, browse, menu: menuElement}) => {
                    const file = audioFilePointerOf(pointer)
                    const selector = new SampleSelector(service, SampleSelectStrategy.forDeviceFile(file))
                    lifecycle.own(selector.configureDrop(drop))
                    if (isDefined(browse)) {lifecycle.own(selector.configureBrowseClick(browse))}
                    if (isDefined(menuElement)) {lifecycle.own(selector.configureContextMenu(menuElement))}
                },
                sampleDropZone: (pointer, entries) => {
                    const file = audioFilePointerOf(pointer)
                    return <SampleDropZone lifecycle={lifecycle} service={service} file={file}
                                           menuItems={() => (entries?.() ?? []).map(entry => PluginEditorMenus.itemOf(entry, shortcutOf))}/>
                },
                libraryMenu: (pointer, path, options) => {
                    if (!PluginCatalogue.stock.some(manifest => manifest.boxType === box.name)) {
                        return panic(`${box.name}: only openDAW's own plugins may browse the sample library`)
                    }
                    const file = audioFilePointerOf(pointer)
                    return SampleLibraryMenu.entryOf(service, file, path, options?.separatorBefore)
                },
                deviceMenu: (entries, options) => {
                    const target = options?.last === true ? menu.last : menu.first
                    target.push(parent => entries().forEach(entry => parent.addMenuItem(PluginEditorMenus.itemOf(entry, shortcutOf))))
                },
                menuButton: (label, entries, options) => (
                    <MenuButton root={PluginEditorMenus.rootOf(entries, shortcutOf)}
                                appearance={isDefined(options?.color) || isDefined(options?.activeColor)
                                || options?.tinyTriangle === true || isDefined(options?.tooltip)
                                    ? {
                                        color: isDefined(options?.color) ? Colors[options.color] : undefined,
                                        activeColor: isDefined(options?.activeColor) ? Colors[options.activeColor] : undefined,
                                        tinyTriangle: options?.tinyTriangle, tooltip: options?.tooltip
                                    }
                                    : options?.colored === false ? undefined : {color: Colors.gray, activeColor: Colors.bright}}
                                pointer={options?.pointer === true} stretch={options?.stretch}>{label}</MenuButton>
                ),
                parameter: (element, parameterProxy, options) => {
                    const parameter = parameterOf(parameterProxy)
                    const changing: HTMLElement = options?.change === false ? element
                        : isBooleanParameter(parameter) ? flipOnClick(element, parameter) : (
                            <RelativeUnitValueDragging lifecycle={lifecycle} editing={editing} parameter={parameter}
                                                       supressValueFlyout={options?.flyout === false} options={options?.guide}>
                                {element}
                            </RelativeUnitValueDragging>
                        )
                    return options?.automation === false ? changing : (
                        <AutomationControl lifecycle={lifecycle} editing={editing} midiLearning={midiLearning}
                                           tracks={unit().tracks} parameter={parameter} offset={options?.offset}>{changing}</AutomationControl>
                    )
                },
                choice: (element, target, value) => Events.subscribe(element, "click",
                    () => editing.modify(() => target.setValue(value))),
                menu: (element, entries) => MenuToggle.install(element, PluginEditorMenus.rootOf(entries, shortcutOf)),
                floatingInput: (anchor, value, options) => {
                    const rect = anchor.getBoundingClientRect()
                    const resolvers = Promise.withResolvers<string>()
                    const at = options?.at
                    Surface.get(anchor).flyout.appendChild(
                        <FloatingTextInput position={isDefined(at) ? {x: at.clientX, y: at.clientY} : {x: rect.left, y: rect.top + (rect.height >> 1)}} value={value}
                                           unit={options?.unit} numeric={options?.numeric} resolvers={resolvers}/>)
                    return resolvers.promise
                },
                valueMenu: (text, entries, observe) => valueMenu(text, PluginEditorMenus.rootOf(entries, shortcutOf), observe),
                automationEntries: parameterProxy => {
                    const parameter = parameterOf(parameterProxy)
                    const tracks = unit().tracks
                    return [tracks.controls(parameter.field).isEmpty()
                        ? {label: "Create Automation", action: () => editing.modify(() => {
                            if (parameter.track.isEmpty()) {tracks.create(TrackType.Value, parameter.field)}
                        })}
                        : {label: "Remove Automation", action: () => editing.modify(() => parameter.track.ifSome(track => tracks.delete(track)))}]
                },
                contextMenu: (element, entries, exclusive) => ContextMenu.subscribe(element, collector => {
                    if (exclusive === true) {collector.stopPropagation()}
                    collector.addItems(...entries(collector.client).map(entry => PluginEditorMenus.itemOf(entry, shortcutOf)))
                }),
                tooltip: (element, text) => TextTooltip.default(element, text),
                grooveEditor: pointer => {
                    const groove = grooveOf(pointer)
                    const element: HTMLElement = <div className={grooveEditorClass}/>
                    const contents = lifecycle.own(new Terminator())
                    const render = () => {
                        contents.terminate()
                        Html.empty(element)
                        element.append(GrooveEditor({
                            lifecycle: contents, service, pointer: groove,
                            groove: groove.targetVertex.mapOr(vertex => Grooves.adapterOf(project, Grooves.asGrooveBox(vertex.box)), null)
                        }))
                    }
                    lifecycle.own(groove.subscribe(render))
                    render()
                    return element
                },
                grooveMenu: (pointer, observe) => {
                    const groove = (): PointerField<Pointers.Groove> => grooveOf(pointer())
                    return valueMenu(() => GrooveMenus.tooltip(project, groove())().replace("Groove: ", ""),
                        MenuItem.root().setRuntimeChildrenProcedure(parent => GrooveMenus.choiceItems(project, [groove()])(parent)), observe)
                },
                notify: (message, icon, origin) => RuntimeNotifier.notify({message, icon, origin}),
                sampleDrop: (target, highlight, locate) => DragAndDrop.installTarget(target, {
                    drag: (_event: DragEvent, data: AnyDragData): boolean =>
                        data.type === "sample" || data.type === "file"
                        || (data.type === "soundfont" && PluginPackages.byBoxType(box.name)
                            .mapOr(({manifest: {accepts}}) => (accepts ?? []).includes("soundfont"), false)),
                    drop: async (event: DragEvent, data: AnyDragData): Promise<void> => {
                        if (data.type === "soundfont") {
                            if (box instanceof InstrumentDeviceSchemaBox) {await SoundfontImport.run(service, data.soundfont, Option.wrap(box))}
                            return
                        }
                        const place = locate(event)
                        if (data.type === "sample") {
                            place([data.sample])
                        } else if (data.type === "file") {
                            place(await services.importFiles(data.files))
                        }
                    },
                    enter: (allowDrop: boolean) => highlight.classList.toggle("accept", allowDrop),
                    leave: () => highlight.classList.remove("accept")
                }),
                window: (spec, content) => PluginWindows.open(service, box, spec, session =>
                    content(PluginEditorContexts.create(session, service, adapter, box, deviceHost, {first: [], last: []}))),
                header: element => {header?.push(element)},
                sampleSource: (element, pointer) => DragAndDrop.installSource(element, () => Option.wrap(pointer()).flatMap(field =>
                    pointerOf(field).targetVertex.flatMap(({box: target}) => target instanceof AudioFileBox ? Option.wrap(target) : Option.None))
                    .mapOr((file): DragSample => {
                        const info = project.boxAdapters.adapterFor(file, AudioFileBoxAdapter).info
                        return {
                            type: "sample",
                            sample: {
                                uuid: UUID.toString(file.address.uuid), name: file.fileName.getValue(), bpm: 0,
                                duration: file.endInSeconds.getValue(),
                                sample_rate: info.mapOr(({sampleRate}) => sampleRate, 0), origin: "import"
                            }
                        }
                    }, null)),
                dialog: ({headline, icon, buttons, growWidth}, content) => {
                    const scope = lifecycle.own(new Terminator())
                    const body = content(PluginEditorContexts.create(scope, service, adapter, box, deviceHost, {first: [], last: []}))
                    const dialog: HTMLDialogElement = (
                        <Dialog headline={headline} icon={IconSymbol.fromName(icon)} cancelable={true} growWidth={growWidth}
                                buttons={buttons.map(({text, primary, action}) => ({
                                    text, primary, onClick: handler => action(() => handler.close())
                                }))}>{body}</Dialog>
                    )
                    document.body.appendChild(dialog)
                    dialog.addEventListener("close", () => scope.terminate(), {once: true})
                    dialog.showModal()
                },
                grooveButton: (pointer, label, options) => {
                    const groove = (): PointerField<Pointers.Groove> => grooveOf(pointer())
                    return (
                        <MenuButton root={MenuItem.root().setRuntimeChildrenProcedure(parent =>
                            GrooveMenus.choiceItems(project, [groove()])(parent))}
                                    appearance={{
                                        framed: options?.framed, tinyTriangle: options?.tinyTriangle,
                                        color: isDefined(options?.color) ? Colors[options.color] : undefined,
                                        tooltip: () => GrooveMenus.tooltip(project, groove())()
                                    }}
                                    pointer={options?.pointer === true}>{label}</MenuButton>
                    )
                }
            },
            project: {
                isPlaying: engine.isPlaying,
                sampleRate: service.audioContext.sampleRate,
                audioFileSeconds: pointer => pointerOf(pointer).targetVertex.flatMap(({box: target}) => target instanceof AudioFileBox
                    ? Option.wrap(target.endInSeconds.getValue() - target.startInSeconds.getValue()) : Option.None),
                audioFile: pointer => audioFileOf(pointer).map(file => ({
                    name: file.fileName,
                    info: file.info.map(({numberOfFrames, sampleRate}) => ({numFrames: numberOfFrames, sampleRate})),
                    peaks: file.peaks.map(peaks => ({
                        numFrames: peaks.numFrames, numChannels: peaks.numChannels,
                        paint: (context, channel, layout) => PeaksPainter.renderPixelStrips(context, peaks, channel, layout)
                    }))
                })),
                subscribeAudioFile: (pointer, observer) => {
                    const loading = new Terminator()
                    const subscription = pointer.catchupAndSubscribe(() => {
                        loading.terminate()
                        audioFileOf(pointer).match({
                            none: () => observer({type: "none"}),
                            some: file => {
                                observer({type: "file", name: file.fileName})
                                loading.own(file.getOrCreateLoader().subscribe(state => {
                                    if (state.type === "loaded") {observer({type: "loaded", name: file.fileName})}
                                    else if (state.type === "progress") {observer({type: "progress", progress: state.progress})}
                                    else if (state.type === "error") {observer({type: "error", reason: state.reason})}
                                }))
                            }
                        })
                    })
                    return Terminable.many(subscription, loading)
                },
                keyAt: position => project.timelineBoxAdapter.keyTrack.keyAt(position),
                subscribeToKeys: observer => project.timelineBoxAdapter.keyTrack.subscribe(() => observer()),
                chordAt: position => project.timelineBoxAdapter.chordTrack.chordAt(position),
                subscribeToChords: observer => project.timelineBoxAdapter.chordTrack.subscribe(() => observer()),
                grooveName: pointer => pointerOf(pointer).targetVertex.mapOr(({box: target}) =>
                    Grooves.adapterOf(project, Grooves.asGrooveBox(target)).label, GrooveMenus.NoneLabel),
                override: (key, value) => engine.overrideDeviceField(box.address.uuid, key, value),
                sidechainLabel: pointer => {
                    const sideChain = sideChainOf(pointer)
                    const label = resolveSidechainLabel(sideChain, project.rootBoxAdapter, deviceHost)
                    return label.length > 0 ? Option.wrap(label) : Option.None
                },
                position: engine.position,
                nextBar: () => PatternSwitch.at(project),
                integers: (key, procedure) => liveStreamReceiver.subscribeIntegers(isDefined(key) ? box.address.append(key) : box.address, procedure),
                floats: (key, procedure) => liveStreamReceiver.subscribeFloats(isDefined(key) ? box.address.append(key) : box.address, procedure),
                float: (key, procedure) => liveStreamReceiver.subscribeFloat(isDefined(key) ? box.address.append(key) : box.address, procedure),
                audition: (pitch, velocity, duration) => {
                    if (!isDefined(duration)) {return NoteLifeCycle.start(signal => engine.noteSignal(signal), unit().uuid, pitch, velocity)}
                    engine.noteSignal({type: "note-audition", uuid: unit().uuid, pitch, duration, velocity})
                    return Terminable.Empty
                },
                savePreset: async ({uuid, name, description}) => {
                    const audioUnitBox = unit().box
                    const bytes = PresetEncoder.encode(audioUnitBox, {
                        excludeEffect: (effect: Box) => DeviceBoxUtils.isChainEffectOf(effect, audioUnitBox)
                    })
                    const now = Date.now()
                    const key = PluginPackages.byBoxType(box.name).mapOr(({manifest}) => manifest.key, box.name)
                    const isInstrument = (entry: string): entry is InstrumentFactories.Keys => Object.keys(InstrumentFactories.Named).includes(entry)
                    const device = isInstrument(key) ? key : panic(`${key} is no instrument`)
                    const id = UUID.validateString(uuid) ? uuid : panic(`${uuid} is no uuid`)
                    await PresetStorage.save({category: "instrument", uuid: id, name, device, description, created: now, modified: now}, bytes)
                },
                tempoAt: position => project.tempoMap.getTempoAt(position),
                subscribeToTempo: observer => project.tempoMap.subscribe(() => observer()),
                padKey: () => deviceHost.asCompositeCell().flatMap(cell =>
                    cell instanceof InstrumentCompositeCellBoxAdapter && cell.isPad ? Option.wrap(cell.indexField.getValue()) : Option.None),
                noteName: note => unit().inputAdapter.flatMap(input =>
                    input instanceof AudioBusBoxAdapter || !isDefined(input.noteName) ? Option.None : input.noteName(note)),
                subscribeToUpdates,
                exportNotes: (name, duration, notes, target) => {
                    const track = unit().tracks.collection.adapters().find(each => each.type === TrackType.Notes)
                    if (!isDefined(track)) {return false}
                    editing.modify(() => {
                        const owner: Option<NoteRegionBox | NoteClipBox> = target === "clip"
                            ? Option.wrap(api.createNoteClip(track.box, track.clips.collection.getMinFreeIndex(), {name}))
                            : api.createTrackRegion(track.box, Math.max(0, service.timeline.snapping.floor(engine.position.getValue())),
                                duration, {name}).map(region => asInstanceOf(region, NoteRegionBox))
                        owner.ifSome(created => {
                            if (created instanceof NoteClipBox) {created.duration.setValue(duration)}
                            notes.forEach(({position, duration: length, pitch, velocity}) =>
                                api.createNoteEvent({owner: created, position, duration: length, pitch, velocity}))
                        })
                    })
                    return true
                },
                useSample: sample => PluginServices.useSample(project, sample),
                isNoteOn: key => notes().isNoteOn(key),
                subscribeToNotes: observer => notes().subscribe(() => observer()),
                bpm: project.timelineBox.bpm,
                previewSample: pointer => pointerOf(pointer).targetVertex
                    .ifSome(({box: target}) => service.samplePlayback.toggle(UUID.toString(target.address.uuid))),
                stopPreview: () => service.samplePlayback.eject(),
                sampleFrames: pointer => PluginServices.sampleFrames(project, pointerOf(pointer)),
                selectedNotes: () => Option.wrap(project.selection.selected().map(({box: selected}) => selected)
                    .find((selected): selected is NoteRegionBox | NoteClipBox =>
                        selected instanceof NoteRegionBox || selected instanceof NoteClipBox)).map(selected => ({
                    kind: selected instanceof NoteRegionBox ? "region" : "clip",
                    duration: selected instanceof NoteRegionBox ? selected.loopDuration.getValue() : selected.duration.getValue(),
                    notes: selected.events.targetVertex.mapOr(({box: collection}) => asInstanceOf(collection, NoteEventCollectionBox)
                        .events.pointerHub.incoming().map(({box: event}) => asInstanceOf(event, NoteEventBox))
                        .map(event => ({position: event.position.getValue(), duration: event.duration.getValue(),
                            pitch: event.pitch.getValue(), velocity: event.velocity.getValue()})), [])
                }))
            },
            boxes: PluginBoxes.access(boxGraph, ownTypes),
            services,
            clipboard: {
                write: (type, data) => ClipboardManager.write(PatternClipboard.encode({type}, data)),
                install: (element, type, valid, {canCopy, canPaste, copy, paste}) => {
                    const format = formatOf(type, valid)
                    return ClipboardManager.install(element, {
                        canCopy,
                        canCut: () => false,
                        canPaste: (entry: ClipboardEntry) => (canPaste?.() ?? true) && PatternClipboard.decode(format, entry).nonEmpty(),
                        copy: () => copy().map(value => PatternClipboard.encode(format, value)),
                        cut: () => Option.None,
                        paste: (entry: ClipboardEntry) => PatternClipboard.decode(format, entry).ifSome(paste)
                    })
                },
                pastable: (type, valid) => PatternClipboard.pastable(formatOf(type, valid)),
                paste: (type, valid, apply) => {PatternClipboard.pasteFromMenu(formatOf(type, valid), box, apply)},
                writeBytes: (type, data) => Clipboard.writeText(ClipboardManager.encode({type, data, count: 1})),
                readBytes: async type => ClipboardManager.decode(await Clipboard.readText())
                    .flatMap(entry => entry.type === type ? Option.wrap(entry.data) : Option.None),
                matches: PatternClipboard.sameShape
            },
            shortcuts: {
                on: (element, id, action) => {
                    const definition = shortcuts()[id] ?? panic(`${box.name} declares no shortcut '${id}'`)
                    const context = ShortcutManager.get().createContext(element, box.name, 1)
                    context.register(definition.shortcut, action)
                    return context
                }
            },
            theme: {
                color: (name, opacity, brightness) => {
                    const color = isDefined(brightness) ? Colors[name].brightness(brightness) : Colors[name]
                    return (isDefined(opacity) ? color.opacity(opacity) : color).toString()
                },
                display: opacity => DisplayPaint.strokeStyle(opacity),
                displayFill: () => DisplayPaint.fillStyle(),
                grid: opacity => DisplayPaint.gridStyle(opacity),
                font: (size, weight) => `${weight === true ? "bold " : typeof weight === "number" ? `${weight} ` : ""}${size}px ${Fonts.Rubik["font-family"]}, sans-serif`
            },
            edit: (procedure, mark) => {editing.modify(procedure, mark)},
            mark: () => editing.mark(),
            revert: () => editing.revertPending(),
            wasmWorker: file => {
                const plugin = PluginPackages.byBoxType(box.name).unwrap(`${box.name} is no plugin`)
                if (!(plugin.manifest.editorWorkers ?? []).includes(file)) {return panic(`${box.name}: '${file}' is no editor worker`)}
                const started = EditorWorkers.compile(plugin.url(file))
                    .then(module => WasmWorker.create({name: file, module, endpoint: WasmWorker.fromUrl(WasmWorkerUrl, file)}))
                const handle: PluginEditorContext.WasmWorker = {
                    call: (method, input, options) => started.then(worker => worker.call(method, input, options)),
                    terminate: () => {started.then(worker => worker.terminate(), EmptyExec)}
                }
                return lifecycle.own(handle)
            },
            scope: () => {
                const scope = lifecycle.own(new Terminator())
                return {
                    context: PluginEditorContexts.create(scope, service, adapter, box, deviceHost, {first: [], last: []}),
                    terminate: () => scope.terminate()
                }
            }
        }
    }
}
