import {
    asInstanceOf,
    EditingDraft,
    EmptyExec,
    Exec,
    Func,
    isDefined,
    JSONValue,
    Lifecycle,
    Option,
    Optional,
    panic,
    Procedure,
    RuntimeNotifier,
    Subscription,
    Terminable,
    Terminator,
    UUID
} from "@opendaw/lib-std"
import {Browser, Clipboard, deferNextFrame, Events, Html, ShortcutDefinitions, ShortcutManager} from "@opendaw/lib-dom"
import {createElement} from "@opendaw/lib-jsx"
import {
    BooleanField,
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
    AutomatableParameterFieldAdapter, NoteStreamReceiver, DeviceHost, Grooves, PluginBoxes, PluginCatalogue, PluginDeviceAdapter, PluginDevices, PluginEditorContext,
    SchemaParameters} from "@opendaw/studio-adapters"
import {
    ClipboardEntry,
    ClipboardManager,
    ContextMenu,
    MenuItem,
    PluginPackages
} from "@opendaw/studio-core"
import {AudioFileBox} from "@opendaw/studio-boxes"
import {PluginServices} from "@/ui/plugins/PluginServices"
import {PluginWindows} from "@/ui/plugins/PluginWindows"
import {DragAndDrop} from "@/ui/DragAndDrop"
import {AnyDragData, DragSample} from "@/ui/AnyDragData"
import {SoundfontImport} from "@/ui/browse/SoundfontImport"
import {Pointers} from "@opendaw/studio-enums"
import {StudioService} from "@/service/StudioService"
import {PluginDialogs} from "@/ui/plugins/PluginDialogs"
import {PluginClipboard} from "@/ui/plugins/PluginClipboard"
import {PluginProjectQueries} from "@/ui/plugins/PluginProjectQueries"
import {DefaultTheme, GrooveEditor as GrooveEditorView, PresetSteps, RelativeUnitValueDragging} from "@opendaw/plugin-ui"
import {AutomationControl} from "@/ui/components/AutomationControl"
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
import {resolveSidechainLabel, SidechainSource, sidechainSources} from "@/ui/devices/SidechainButton"
import {PluginShortcuts} from "@/ui/plugins/PluginShortcuts"
import {PluginEditorMenus} from "@/ui/plugins/PluginEditorMenus"
import {PluginPresetChoice} from "@/ui/plugins/PluginPresetChoice"
import {Fonts} from "@/ui/Fonts"
import {TutorialTargets} from "@/tutorial/TutorialTargets"
import {EditorWorkers} from "@/ui/devices/EditorWorkers"
import {FloatingTextInput} from "@/ui/components/FloatingTextInput"
import {Surface} from "@/ui/surface/Surface"
import {SampleSelector, SampleSelectStrategy} from "@/ui/devices/SampleSelector"
import {RecordSampleDialog} from "@/ui/recording/RecordSampleDialog"
import {AudioFileBoxAdapter} from "@opendaw/studio-adapters"
import {PeaksPainter} from "@opendaw/lib-fusion"
import {NamModelControls} from "@/ui/plugins/neural-amp/NamModelControls"
import {SoundfontControls} from "@/ui/plugins/soundfont/SoundfontControls"

const isBooleanParameter = (parameter: AutomatableParameterFieldAdapter<number> | AutomatableParameterFieldAdapter<boolean>): parameter is AutomatableParameterFieldAdapter<boolean> =>
    typeof parameter.getValue() === "boolean"

const isGroove = (pointer: PointerField): pointer is PointerField<Pointers.Groove> => pointer.pointerType === Pointers.Groove

export namespace PluginEditorContexts {
    // a development build: localhost or dev.opendaw.studio
    export const isDevelopment = (): boolean => Browser.isLocalHost() || location.origin.includes("dev.opendaw.studio")

    export const create = (lifecycle: Lifecycle, service: StudioService, adapter: PluginDeviceAdapter,
                           box: DeviceSchemaBox, deviceHost: DeviceHost,
                           menu: { readonly first: Array<Procedure<MenuItem>>, readonly last: Array<Procedure<MenuItem>> },
                           header?: Array<HTMLElement>,
                           draft: EditingDraft = service.project.editing.draft()): PluginEditorContext => {
        const {project} = service
        const {editing, midiLearning, engine, boxGraph, liveStreamReceiver} = project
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
        const typeOf = (type: string): string => PluginClipboard.typeOf(box.name, type)
        const formatOf = <T, >(type: string, valid: PluginEditorContext.Valid<T>): PatternClipboard.Format<T> => ({type: typeOf(type), valid})
        const ownerOf = (owner: Optional<PluginEditorContext.Box>): SchemaBox => !isDefined(owner) ? box
            : owner instanceof SchemaBox && (owner === box || ownTypes.includes(owner.name)) ? owner : panic(`${owner.name} is no box of this plugin`)
        const fieldOf = (name: string, owner: Optional<PluginEditorContext.Box>): Field => PluginBoxes.fieldAt(ownerOf(owner), name)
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
        const flipOnClick = (element: HTMLElement, parameter: AutomatableParameterFieldAdapter<boolean>): HTMLElement => {
            lifecycle.own(Events.subscribe(element, "click", () => editing.modify(() => parameter.setValue(!parameter.getValue()))))
            return element
        }
        const presets: PluginEditorContext.Presets = {
            list: () => PluginPresetChoice.list(box),
            current: () => PluginPresetChoice.current(box),
            step: direction => PluginPresetChoice.step(project, box, direction),
            choose: index => PluginPresetChoice.choose(project, box, index),
            reset: () => PluginPresetChoice.reset(project, box),
            mix: parts => PluginPresetChoice.mix(project, box, parts),
            catchupAndSubscribe: observer => {
                observer(PluginPresetChoice.current(box))
                return PluginPresetChoice.subscribe(project, box, () => observer(PluginPresetChoice.current(box)))
            }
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
                presetSteps: () => PresetSteps({lifecycle, presets}),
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
                soundfont: (file, presetIndex) => SoundfontControls.create(lifecycle, service, boxGraph, editing,
                    soundfontPointerOf(file),
                    presetIndex instanceof Int32Field ? presetIndex : panic(`${box.name}: '${presetIndex.fieldName}' is no integer field`)),
                neuralAmpModel: pointer => NamModelControls.create(lifecycle, boxGraph, editing,
                    modelPointerOf(pointer)),
                sampleTarget: (pointer, {drop, browse, menu: menuElement, record}) => {
                    const file = audioFilePointerOf(pointer)
                    const selector = new SampleSelector(service, SampleSelectStrategy.forDeviceFile(file))
                    lifecycle.own(selector.configureDrop(drop))
                    if (isDefined(browse)) {lifecycle.own(selector.configureBrowseClick(browse))}
                    if (isDefined(menuElement)) {lifecycle.own(selector.configureContextMenu(menuElement))}
                    if (isDefined(record)) {
                        lifecycle.own(Events.subscribe(record, "click", () => selector.record().then(EmptyExec, console.warn)))
                    }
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
                parameter: (element, parameterProxy, options) => {
                    const parameter = parameterOf(parameterProxy)
                    TutorialTargets.offerControl(lifecycle, parameter.address, element)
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
                automationEntries: parameterProxy => {
                    const parameter = parameterOf(parameterProxy)
                    return [!PluginProjectQueries.isAutomated(unit(), parameter)
                        ? {label: "Create Automation", action: () => PluginProjectQueries.automate(project, unit(), parameter, true)}
                        : {label: "Remove Automation", action: () => PluginProjectQueries.automate(project, unit(), parameter, false)}]
                },
                contextMenu: (element, entries, exclusive) => ContextMenu.subscribe(element, collector => {
                    if (exclusive === true) {collector.stopPropagation()}
                    collector.addItems(...entries(collector.client).map(entry => PluginEditorMenus.itemOf(entry, shortcutOf)))
                }),
                tooltip: (element, text) => TextTooltip.default(element, text),
                grooveEditor: pointer => {
                    const groove = grooveOf(pointer)
                    const element = GrooveEditorView.container()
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
                notify: (message, icon, origin) => RuntimeNotifier.notify({message, icon, origin}),
                recordSample: () => service.hasProfile ? RecordSampleDialog.open(service) : Promise.resolve(Option.None),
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
                    content(PluginEditorContexts.create(session, service, adapter, box, deviceHost, {first: [], last: []}, undefined, draft))),
                header: element => {header?.push(element)},
                sampleSource: (element, pointer) => DragAndDrop.installSource(element, () => Option.wrap(pointer()).flatMap(field =>
                    pointerOf(field).targetVertex.flatMap(({box: target}) => target instanceof AudioFileBox ? Option.wrap(target) : Option.None))
                    .mapOr((file): DragSample => PluginProjectQueries.dragSample(project, file), null)),
                dialog: (spec: PluginEditorContext.Dialog | PluginEditorContext.DialogHead,
                         content: Func<PluginEditorContext, HTMLElement> | PluginEditorContext.DialogView,
                         input?: JSONValue, receive?: Procedure<JSONValue>): void => {
                    const scope = lifecycle.spawn()
                    const context = PluginEditorContexts.create(scope, service, adapter, box, deviceHost, {first: [], last: []}, undefined, draft)
                    const body = content(context, input ?? null, value => receive?.(value))
                    if (body instanceof HTMLElement) {
                        PluginDialogs.show(spec, body, PluginDialogs.isDialog(spec) ? spec.buttons : [], scope)
                    } else {
                        PluginDialogs.show(spec, body.element, body.buttons, scope)
                    }
                },
                isParameter: (target): target is PluginEditorContext.Parameter<number> | PluginEditorContext.Parameter<boolean> =>
                    target instanceof AutomatableParameterFieldAdapter,
                isValue: (target): target is PluginEditorContext.Value<number> | PluginEditorContext.Value<boolean> | PluginEditorContext.Value<string> =>
                    target instanceof Int32Field || target instanceof Float32Field || target instanceof BooleanField || target instanceof StringField,
                grooveEntries: pointer => GrooveMenus.choiceEntries(project, [grooveOf(pointer)]),
                grooveName: pointer => GrooveMenus.nameOf(project, grooveOf(pointer))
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
                audition: (pitch, velocity, duration) => PluginProjectQueries.audition(project, unit(), pitch, velocity, duration),
                savePreset: spec => PluginProjectQueries.savePreset(box.name, unit(), spec),
                tempoAt: position => project.tempoMap.getTempoAt(position),
                subscribeToTempo: observer => project.tempoMap.subscribe(() => observer()),
                padKey: () => PluginProjectQueries.padKey(deviceHost),
                noteName: note => PluginProjectQueries.noteName(unit(), note),
                subscribeToUpdates,
                exportNotes: (name, duration, notes, target) =>
                    PluginProjectQueries.exportNotes(service, unit(), name, duration, notes, target),
                useSample: sample => PluginServices.useSample(project, sample),
                isNoteOn: key => notes().isNoteOn(key),
                subscribeToNotes: observer => notes().subscribe(() => observer()),
                bpm: project.timelineBox.bpm,
                previewSample: pointer => pointerOf(pointer).targetVertex
                    .ifSome(({box: target}) => service.samplePlayback.toggle(UUID.toString(target.address.uuid))),
                stopPreview: () => service.samplePlayback.eject(),
                sampleFrames: pointer => PluginServices.sampleFrames(project, pointerOf(pointer)),
                selectedNotes: () => PluginProjectQueries.selectedNotes(project)
            },
            boxes: PluginBoxes.access(boxGraph, ownTypes),
            services,
            clipboard: {
                write: (type, data) => ClipboardManager.write(PatternClipboard.encode({type: typeOf(type)}, data)),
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
                writeBytes: (type, data) => Clipboard.writeText(ClipboardManager.encode({type: typeOf(type), data, count: 1})),
                readBytes: async type => ClipboardManager.decode(await Clipboard.readText())
                    .flatMap(entry => entry.type === typeOf(type) ? Option.wrap(entry.data) : Option.None),
                matches: PatternClipboard.sameShape
            },
            presets,
            shortcuts: {
                on: (element, id, action) => {
                    const definition = shortcuts()[id] ?? panic(`${box.name} declares no shortcut '${id}'`)
                    const context = ShortcutManager.get().createContext(element, box.name, 1)
                    context.register(definition.shortcut, action)
                    return context
                }
            },
            theme: DefaultTheme.of(Fonts.Rubik["font-family"]),
            edit: (procedure, mark) => {draft.modify(procedure, mark)},
            mark: () => draft.mark(),
            revert: () => draft.revertPending(),
            undo: () => {editing.undo()},
            development: isDevelopment(),
            wasmWorker: file => lifecycle.own(EditorWorkers.start(box.name, file)),
            scope: () => {
                const scope = lifecycle.spawn()
                return {
                    context: PluginEditorContexts.create(scope, service, adapter, box, deviceHost, {first: [], last: []}, undefined, draft),
                    terminate: () => scope.terminate()
                }
            }
        }
    }
}
