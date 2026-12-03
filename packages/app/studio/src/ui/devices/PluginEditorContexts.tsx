import {asInstanceOf, Exec, isDefined, Lifecycle, Option, Optional, panic, Subscription} from "@opendaw/lib-std"
import {deferNextFrame, ShortcutDefinitions, ShortcutManager} from "@opendaw/lib-dom"
import {createElement} from "@opendaw/lib-jsx"
import {
    BooleanField,
    DeviceFields,
    DeviceSchemaBox,
    Field,
    Float32Field,
    Int32Field,
    PointerField,
    PointerTypes,
    PrimitiveField,
    StringField
} from "@opendaw/lib-box"
import {
    AudioBusBoxAdapter, DeviceHost, NoteLifeCycle, PluginBoxes, PluginDeviceAdapter, PluginEditorContext, SchemaParameters, TrackType
} from "@opendaw/studio-adapters"
import {CanvasPainter, ClipboardEntry, ClipboardManager, ContextMenu, MenuItem, PluginPackages} from "@opendaw/studio-core"
import {NoteRegionBox} from "@opendaw/studio-boxes"
import {Colors, Pointers} from "@opendaw/studio-enums"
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
import {SamplerValueLabel} from "@/ui/devices/instruments/SamplerDeviceEditor/SamplerValueLabel"
import {NumberInput} from "@/ui/components/NumberInput"
import {Checkbox} from "@/ui/components/Checkbox"
import {MenuButton} from "@/ui/components/MenuButton"
import {TextTooltip} from "@/ui/surface/TextTooltip"
import {GrooveMenus} from "@/ui/grooves/GrooveMenus"
import {PatternSwitch} from "@/ui/devices/PatternSwitch"
import {PatternClipboard} from "@/ui/devices/PatternClipboard"
import {PluginShortcuts} from "@/ui/devices/PluginShortcuts"
import {PluginEditorMenus} from "@/ui/devices/PluginEditorMenus"
import {Fonts} from "@/ui/Fonts"

const isGroove = (pointer: PointerField): pointer is PointerField<Pointers.Groove> => pointer.pointerType === Pointers.Groove

// The host's side of the plugin framework: the context a plugin's editor draws its controls area with, built on the
// house components (plans/opendaw-plugin-fold.md, section 3).
export namespace PluginEditorContexts {
    export const create = (lifecycle: Lifecycle, service: StudioService, adapter: PluginDeviceAdapter,
                           box: DeviceSchemaBox, deviceHost: DeviceHost): PluginEditorContext => {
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
        const formatOf = <T, >(type: string, valid: PluginEditorContext.Valid<T>): PatternClipboard.Format<T> => ({type, valid})
        const numberField = (name: string): PrimitiveField<number, PointerTypes> => {
            const field: Field = box.field(name).unwrap(`no field '${name}'`)
            return field instanceof Int32Field || field instanceof Float32Field ? field : panic(`'${name}' is no number field`)
        }
        return {
            lifecycle,
            box,
            parameters: {
                number: name => SchemaParameters.knob(adapter.parameters, name),
                boolean: name => SchemaParameters.toggle(adapter.parameters, name)
            },
            fields: {
                number: numberField,
                boolean: name => DeviceFields.typed(box, name, BooleanField),
                string: name => DeviceFields.typed(box, name, StringField)
            },
            ui: {
                knob: (parameter, options) => ControlBuilder.createKnob({
                    lifecycle, editing, midiLearning, adapter, parameter, anchor: options?.anchor ?? parameter.anchor
                }),
                toggle: parameter => (
                    <ParameterToggleButton lifecycle={lifecycle} editing={editing} parameter={parameter}/>
                ),
                radioGroup: (field, choices) => (
                    <RadioGroup lifecycle={lifecycle}
                                appearance={{framed: true}}
                                model={EditWrapper.forValue(editing, field)}
                                elements={choices.map(({value, label}) => ({value, element: (<span>{label}</span>)}))}/>
                ),
                dropDown: (field, values, options) => (
                    <DropDown lifecycle={lifecycle}
                              owner={EditWrapper.forValue(editing, field)}
                              provider={() => values}
                              appearance={{framed: true, landscape: true, color: Colors.dark, activeColor: Colors.white}}
                              mapping={options?.label ?? (value => value)}
                              width={options?.width}/>
                ),
                canvas: paint => {
                    const element: HTMLCanvasElement = <canvas/>
                    const painter = lifecycle.own(new CanvasPainter(element, ({context, devicePixelRatio, actualWidth, actualHeight}) =>
                        paint({context, devicePixelRatio, width: actualWidth, height: actualHeight})))
                    return {element, update: painter.requestUpdate}
                },
                parameterLabel: parameter => (
                    <AutomationControl lifecycle={lifecycle} editing={editing} midiLearning={midiLearning}
                                       tracks={unit().tracks} parameter={parameter}>
                        <RelativeUnitValueDragging lifecycle={lifecycle} editing={editing} parameter={parameter} supressValueFlyout={true}>
                            <ParameterLabel lifecycle={lifecycle} parameter={parameter} classList={["center"]} framed={true}/>
                        </RelativeUnitValueDragging>
                    </AutomationControl>
                ),
                valueLabel: (spec, observe) => SamplerValueLabel.create(lifecycle, editing, observe,
                    {...spec, name: "", parse: spec.parse ?? SamplerValueLabel.numberIn}),
                choiceLabel: ({names, get, set, available}, observe) => SamplerValueLabel.choice(lifecycle, observe,
                    {names, get, set: index => editing.modify(() => set(index)), available}),
                numberInput: (field, options) => (
                    <NumberInput lifecycle={lifecycle} model={EditWrapper.forValue(editing, field)} step={options?.step}/>
                ),
                checkbox: (field, label) => (
                    <Checkbox lifecycle={lifecycle} model={EditWrapper.forValue(editing, field)} appearance={{framed: true}}>
                        <span>{label}</span>
                    </Checkbox>
                ),
                menuButton: (label, entries) => (
                    <MenuButton root={PluginEditorMenus.rootOf(entries, shortcutOf)}
                                appearance={{color: Colors.gray, activeColor: Colors.bright}}>{label}</MenuButton>
                ),
                contextMenu: (element, entries) => ContextMenu.subscribe(element, collector =>
                    collector.addItems(...entries().map(entry => PluginEditorMenus.itemOf(entry, shortcutOf)))),
                tooltip: (element, text) => TextTooltip.default(element, text),
                grooveMenu: pointer => {
                    const groove = isGroove(pointer) ? pointer : panic(`${pointer.fieldName} points at no groove`)
                    const label: HTMLElement = <label className="value"/>
                    const show = (): void => {label.textContent = GrooveMenus.tooltip(project, groove)().replace("Groove: ", "")}
                    lifecycle.own(subscribeToUpdates(show))
                    show()
                    return (
                        <MenuButton root={MenuItem.root().setRuntimeChildrenProcedure(parent =>
                            GrooveMenus.choiceItems(project, [groove])(parent))}
                                    appearance={{color: Colors.gray, activeColor: Colors.bright}}>{label}</MenuButton>
                    )
                }
            },
            project: {
                isPlaying: engine.isPlaying,
                position: engine.position,
                nextBar: () => PatternSwitch.at(project),
                integers: (key, procedure) => liveStreamReceiver.subscribeIntegers(box.address.append(key), procedure),
                floats: (key, procedure) => liveStreamReceiver.subscribeFloats(box.address.append(key), procedure),
                audition: (pitch, velocity) => NoteLifeCycle.start(signal => engine.noteSignal(signal), unit().uuid, pitch, velocity),
                noteName: note => unit().inputAdapter.flatMap(input =>
                    input instanceof AudioBusBoxAdapter || !isDefined(input.noteName) ? Option.None : input.noteName(note)),
                subscribeToUpdates,
                exportNotes: (name, duration, notes) => {
                    const track = unit().tracks.collection.adapters().find(each => each.type === TrackType.Notes)
                    if (!isDefined(track)) {return}
                    editing.modify(() => api.createTrackRegion(track.box,
                        Math.max(0, service.timeline.snapping.floor(engine.position.getValue())), duration, {name})
                        .ifSome(region => notes.forEach(({position, duration: length, pitch, velocity}) =>
                            api.createNoteEvent({owner: asInstanceOf(region, NoteRegionBox), position, duration: length, pitch, velocity}))))
                }
            },
            boxes: {
                collect: PluginBoxes.collect,
                append: (name, field, procedure) => PluginBoxes.append(boxGraph, ownTypes, name, field, procedure),
                move: PluginBoxes.move,
                remove: PluginBoxes.remove,
                targetOf: PluginBoxes.targetOf,
                refer: (pointer, uuid) => PluginBoxes.refer(boxGraph, pointer, uuid)
            },
            clipboard: {
                write: (type, data) => ClipboardManager.write(PatternClipboard.encode({type}, data)),
                install: (element, type, valid, {canCopy, copy, paste}) => {
                    const format = formatOf(type, valid)
                    return ClipboardManager.install(element, {
                        canCopy,
                        canCut: () => false,
                        canPaste: (entry: ClipboardEntry) => PatternClipboard.decode(format, entry).nonEmpty(),
                        copy: () => copy().map(value => PatternClipboard.encode(format, value)),
                        cut: () => Option.None,
                        paste: (entry: ClipboardEntry) => PatternClipboard.decode(format, entry).ifSome(paste)
                    })
                },
                pastable: (type, valid) => PatternClipboard.pastable(formatOf(type, valid)),
                paste: (type, valid, apply) => {PatternClipboard.pasteFromMenu(formatOf(type, valid), box, apply)}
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
                color: name => Colors[name].toString(),
                display: opacity => DisplayPaint.strokeStyle(opacity),
                font: (size, bold) => `${bold === true ? "bold " : ""}${size}px ${Fonts.Rubik["font-family"]}, sans-serif`
            },
            edit: (procedure, mark) => {editing.modify(procedure, mark)},
            mark: () => editing.mark()
        }
    }
}
