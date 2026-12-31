import {
    asDefined, asInstanceOf, DefaultObservableValue, EmptyExec, EmptyProcedure, Exec, Func, isDefined, JSONValue, Option, Optional,
    panic, Procedure, Provider, Terminator, UUID
} from "@opendaw/lib-std"
import {Events} from "@opendaw/lib-dom"
import {
    Address, BooleanField, DeviceSchemaBox, Field, Float32Field, Int32Field, PointerField, PointerTypes, PrimitiveField, SchemaBox, StringField
} from "@opendaw/lib-box"
import {PluginBoxes, PluginEditorContext, type Sample, SchemaParameters} from "@opendaw/studio-adapters"
import {ControlSourceIndicator, DefaultTheme, Edits, RelativeUnitValueDragging, NamModelControls, SampleDropZone,
    SoundfontControls, UiHost} from "@opendaw/plugin-ui"
import {createElement} from "@opendaw/lib-jsx"
import {FrameProtocol} from "./FrameProtocol"
import {FrameParameter} from "./FrameParameter"
import {FrameReplica} from "./FrameReplica"
import {FrameOverlays} from "./FrameOverlays"
import {FrameGrooveEditor} from "./FrameGrooveEditor"
import {FrameProject} from "./FrameProject"
import {DropKind, FrameDrops} from "./FrameDrops"

type Construct = {
    readonly lifecycle: Terminator
    readonly replica: FrameReplica
    readonly box: DeviceSchemaBox
    readonly ownTypes: ReadonlyArray<string>
    readonly parameters: FrameContext.Parameters
    readonly project: FrameProject
    readonly sampleRate: number
    readonly development: boolean
    readonly fontFamily: string
    readonly send: Procedure<FrameProtocol.FrameMessage>
    readonly overlays: FrameOverlays
    readonly drops: FrameDrops
    // the editor module once loaded, a dialog's or window's view is one of its exports
    readonly exports: { module: Option<object> }
    // a scope's context adds nothing to the device menu, as in the studio
    readonly root: boolean
}

// The editor context inside a frame: reads the replica, edits it and sends the edit to the studio
export namespace FrameContext {
    export type Parameters = {
        readonly numbers: ReadonlyArray<FrameParameter<number>>
        readonly booleans: ReadonlyArray<FrameParameter<boolean>>
    }

    export const parametersOf = (box: SchemaBox, replica: FrameReplica): Parameters => {
        const numbers: Array<FrameParameter<number>> = []
        const booleans: Array<FrameParameter<boolean>> = []
        const notePosition = (field: Field): Procedure<number> => {
            const key = FrameProtocol.keyOf(field.address.fieldKeys)
            return position => replica.notePosition(key, position)
        }
        SchemaParameters.describe(box).forEach(description => {
            if (description.type === "boolean") {
                const {field, valueMapping, stringMapping, name} = description
                booleans.push(new FrameParameter({field, valueMapping, stringMapping, name, anchor: undefined, notePosition: notePosition(field)}))
            } else {
                const {field, valueMapping, stringMapping, name, anchor} = description
                numbers.push(new FrameParameter({field, valueMapping, stringMapping, name, anchor, notePosition: notePosition(field)}))
            }
        })
        return {numbers, booleans}
    }

    export const create = (construct: Construct): PluginEditorContext => {
        const {lifecycle, replica, box, ownTypes, parameters, project, sampleRate, development, fontFamily, send, overlays, drops, exports, root} = construct
        const ownerOf = (owner: Optional<PluginEditorContext.Box>): SchemaBox => !isDefined(owner) ? box
            : owner instanceof SchemaBox && (owner === box || ownTypes.includes(owner.name)) ? owner : panic(`${owner.name} is no box of this plugin`)
        const fieldOf = (name: string, owner: Optional<PluginEditorContext.Box>): Field => PluginBoxes.fieldAt(ownerOf(owner), name)
        const numberField = (name: string, owner: Optional<PluginEditorContext.Box>): PrimitiveField<number, PointerTypes> => {
            const field = fieldOf(name, owner)
            return field instanceof Int32Field || field instanceof Float32Field ? field : panic(`'${name}' is no number field`)
        }
        const parameterAt = <T extends number | boolean>(list: ReadonlyArray<FrameParameter<T>>, path: string): FrameParameter<T> => {
            const field = PluginBoxes.fieldAt(box, path)
            return list.find(parameter => parameter.field === field) ?? panic(`'${path}' is no parameter of ${box.name}`)
        }
        // the audio files an edit uses and releases, sent with it
        const files = {samples: new Map<string, Sample>(), releases: new Set<string>()}
        const edit = (procedure: Exec, mark: boolean = true): void => {
            if (replica.isApplying()) {return replica.defer(() => edit(procedure, mark))}
            if (!replica.graph.inTransaction()) {
                files.samples.clear()
                files.releases.clear()
            }
            replica.record(procedure, ({tasks, positions}) => {
                const samples = Array.from(files.samples.values())
                const releases = Array.from(files.releases)
                if (tasks.length === 0 && releases.length === 0) {return}
                send({type: "transaction", tasks, mark, positions: Array.from(positions, ([key, position]) => ({key, position})), samples, releases})
            })
        }
        const mark = (): void => send({type: "mark"})
        const revert = (): void => send({type: "revert"})
        const edits = Edits.of({edit, mark, revert})
        const mapMode = new DefaultObservableValue(false)
        const keyOf = (parameter: PluginEditorContext.Parameter<number> | PluginEditorContext.Parameter<boolean>): string =>
            parameter instanceof FrameParameter ? parameter.key : panic(`${parameter.name} is no parameter of ${box.name}`)
        const pointerOf = (pointer: PluginEditorContext.Pointer): PointerField =>
            pointer instanceof PointerField ? pointer : panic("The pointer is no field of this plugin")
        const pointerKeyOf = (pointer: PluginEditorContext.Pointer): string => pointerOf(pointer).address.toString()
        const isBooleanParameter = (parameter: PluginEditorContext.Parameter<number> | PluginEditorContext.Parameter<boolean>)
            : parameter is PluginEditorContext.Parameter<boolean> => typeof parameter.getValue() === "boolean"
        const boxes = PluginBoxes.access(replica.graph, ownTypes)
        // drop, browse and record load into the audio file pointer, its menu records and removes before `entries`
        const sampleTarget = (pointer: PluginEditorContext.Pointer, drop: HTMLElement, browse: Optional<HTMLElement>,
                              menu: Optional<HTMLElement>, record: Optional<HTMLElement>,
                              entries: Provider<ReadonlyArray<PluginEditorContext.MenuEntry>>): void => {
            const field = pointerOf(pointer)
            const key = field.address.toString()
            const target = (action: "drop" | "browse" | "record" | "remove", files: ReadonlyArray<File>, shift: boolean): void =>
                send({type: "sample-target", key, action, files, shift})
            lifecycle.own(drops.target(drop, drop, kind => kind === "sample" || kind === "file",
                ({event, files}) => target("drop", files, event.shiftKey)))
            if (isDefined(browse)) {lifecycle.own(Events.subscribe(browse, "click", () => target("browse", [], false)))}
            if (isDefined(record)) {lifecycle.own(Events.subscribe(record, "click", () => target("record", [], false)))}
            if (isDefined(menu)) {
                lifecycle.own(overlays.contextMenu(menu, () => ({
                    type: "entries", entries: [{
                        label: "Record Sample...", action: () => target("record", [], false)
                    }, {
                        label: "Remove Sample", selectable: field.nonEmpty(), action: () => target("remove", [], false)
                    }, ...entries()]
                })))
            }
        }
        const exportOf = (view: unknown): string => exports.module.flatMap(module => Option.wrap(Object.entries(module)
            .find(([name, value]) => name !== "default" && value === view)).map(([name]) => name))
            .unwrap("A dialog's or window's view in a frame is an export of the editor module")
        const context: PluginEditorContext = {
            lifecycle,
            box,
            parameters: {
                number: path => parameterAt(parameters.numbers, path),
                boolean: path => parameterAt(parameters.booleans, path),
                key: path => PluginBoxes.fieldAt(box, path).address.fieldKeys[0]
            },
            fields: {
                number: numberField,
                boolean: (name, owner) => asInstanceOf(fieldOf(name, owner), BooleanField),
                string: (name, owner) => asInstanceOf(fieldOf(name, owner), StringField),
                pointer: (path, owner) => asInstanceOf(fieldOf(path, owner), PointerField)
            },
            ui: {
                soundfont: (file, presetIndex) => {
                    const presetField = presetIndex instanceof Int32Field ? presetIndex : panic("The preset index is no integer field of this plugin")
                    const view = SoundfontControls.create({
                        soundfont: button => lifecycle.own(overlays.menuToggle(button, () => project.soundfontMenu(file, "soundfonts"))),
                        preset: button => lifecycle.own(overlays.menuToggle(button, () => project.soundfontMenu(file, "presets")))
                    })
                    lifecycle.own(project.subscribeSoundfont(file, presetField, ({soundfont, preset, count}) => {
                        view.soundfont(soundfont)
                        view.preset(preset)
                        view.count(count)
                    }))
                    return view.element
                },
                neuralAmpModel: pointer => {
                    const view = NamModelControls.create(lifecycle, {
                        tone3000: () => project.namAction(pointer, "tone3000"),
                        local: () => project.namAction(pointer, "local"),
                        menu: button => lifecycle.own(overlays.menuToggle(button, () => project.namMenu(pointer))),
                        step: direction => project.namAction(pointer, direction === -1 ? "previous" : "next"),
                        info: () => project.namAction(pointer, "info")
                    })
                    view.steps({previous: false, next: false})
                    view.loaded(false)
                    lifecycle.own(project.subscribeNamModel(pointer, ({logo, pack, model, steps, loaded}) => {
                        if (logo.length > 0) {view.logo(logo)}
                        view.pack(pack)
                        view.model(model)
                        view.steps(steps)
                        view.loaded(loaded)
                    }))
                    return view.element
                },
                openMenu: (anchor, entries) => {overlays.openMenu(anchor, entries)},
                sidechainEntries: (pointer, select) => project.sidechainEntries(pointer, select, procedure => edit(procedure)),
                sampleDropZone: (pointer, entries) => {
                    const view = SampleDropZone.create()
                    sampleTarget(pointer, view.element, view.element, view.element, undefined, () => entries?.() ?? [])
                    lifecycle.own(project.subscribeAudioFile(pointer, state => {
                        switch (state.type) {
                            case "none":
                                view.error(false)
                                return view.sample(undefined)
                            case "file":
                            case "loaded":
                                view.error(false)
                                return view.sample(state.name)
                            case "progress":
                                return view.error(false)
                            case "error":
                                return view.error(true)
                        }
                    }))
                    return view.element
                },
                libraryMenu: (pointer, path, options) => project.libraryMenu(pointer, path, options?.separatorBefore),
                sampleTarget: (pointer, {drop, browse, menu, record}) => sampleTarget(pointer, drop, browse, menu, record, () => []),
                deviceMenu: (entries, options) => {if (root) {overlays.deviceMenu(entries, options?.last === true)}},
                parameter: (element, parameter, options) => {
                    const key = keyOf(parameter)
                    const flip = (target: PluginEditorContext.Parameter<boolean>): HTMLElement => {
                        lifecycle.own(Events.subscribe(element, "click", () => edit(() => target.setValue(!target.getValue()))))
                        return element
                    }
                    const changing: HTMLElement = options?.change === false ? element
                        : isBooleanParameter(parameter) ? flip(parameter) : (
                            <RelativeUnitValueDragging lifecycle={lifecycle} editing={edits} parameter={parameter}
                                                       supressValueFlyout={options?.flyout === false} options={options?.guide}>
                                {element}
                            </RelativeUnitValueDragging>
                        )
                    if (options?.automation === false) {return changing}
                    const wrapper: HTMLElement = (<div className={ControlSourceIndicator.className}>{changing}</div>)
                    const target = asDefined(wrapper.firstElementChild, "firstElementChild not defined")
                    const sources = parameter instanceof FrameParameter ? parameter : panic(`${parameter.name} has no sources`)
                    ControlSourceIndicator.install(lifecycle, sources, mapMode, wrapper, target, options?.offset ?? 0)
                    lifecycle.own(overlays.contextMenu(target, () => ({type: "parameter", key})))
                    return wrapper
                },
                choice: (element, target, value) => Events.subscribe(element, "click", () => edit(() => target.setValue(value))),
                menu: (element, entries) => overlays.menuToggle(element, entries),
                floatingInput: (anchor, value, options) => overlays.floatingInput(anchor, value, options),
                automationEntries: parameter => {
                    const key = keyOf(parameter)
                    return [project.isAutomated(key)
                        ? {label: "Remove Automation", action: () => send({type: "automation", key, create: false})}
                        : {label: "Create Automation", action: () => send({type: "automation", key, create: true})}]
                },
                contextMenu: (element, entries, exclusive) =>
                    overlays.contextMenu(element, client => ({type: "entries", entries: entries(client)}), exclusive),
                tooltip: (element, text) => UiHost.get().tooltip(element, () => {
                    const rect = element.getBoundingClientRect()
                    return {clientX: rect.left, clientY: rect.bottom + 8, text: text()}
                }),
                grooveEditor: pointer => FrameGrooveEditor.create(lifecycle, project, overlays, pointer),
                notify: (message, icon) => send({type: "notify", message, icon}),
                recordSample: () => project.services(id => send({type: "record-sample", id}))
                    .then(samples => Option.wrap(samples.at(0))),
                sampleDrop: (target, highlight, locate) => drops.target(target, highlight,
                    (kind: DropKind) => kind === "sample" || kind === "file" || (kind === "soundfont" && drops.soundfonts),
                    ({event, kind, files}) => {
                        if (kind === "soundfont") {return drops.samples([], EmptyProcedure)}
                        drops.samples(files, locate(event))
                    }),
                window: ({title, icon, width, height, resizable, minWidth, minHeight}, content) =>
                    send({type: "window", name: exportOf(content), title, icon, width, height,
                        resizable: resizable === true, minWidth: minWidth ?? 0, minHeight: minHeight ?? 0}),
                header: element => {if (root) {overlays.header(element)}},
                presetSteps: () => {if (root) {send({type: "preset-steps"})}},
                sampleSource: (element, pointer) => {
                    element.draggable = true
                    return Events.subscribe(element, "dragstart", (event: DragEvent) => {
                        const field = pointer()
                        const transfer = event.dataTransfer
                        if (!isDefined(field) || !isDefined(transfer) || pointerOf(field).isEmpty()) {
                            event.preventDefault()
                            return
                        }
                        transfer.setData("application/json", "{custom: true}")
                        transfer.effectAllowed = "copyMove"
                        send({type: "sample-source", key: pointerOf(field).address.toString()})
                    })
                },
                dialog: (spec: PluginEditorContext.Dialog | PluginEditorContext.DialogHead,
                         content: Func<PluginEditorContext, HTMLElement> | PluginEditorContext.DialogView,
                         input?: JSONValue, receive?: Procedure<JSONValue>): void => {
                    if (!isDefined(receive)) {return panic("A dialog in a frame shows a view: ui.dialog(head, view, input, receive)")}
                    project.dialog(spec, exportOf(content), input ?? null, receive)
                },
                isParameter: (target): target is PluginEditorContext.Parameter<number> | PluginEditorContext.Parameter<boolean> =>
                    target instanceof FrameParameter,
                isValue: (target): target is PluginEditorContext.Value<number> | PluginEditorContext.Value<boolean> | PluginEditorContext.Value<string> =>
                    target instanceof Int32Field || target instanceof Float32Field || target instanceof BooleanField || target instanceof StringField,
                grooveEntries: pointer => project.grooveEntries(pointer),
                grooveName: pointer => project.grooveName(pointer)
            },
            theme: DefaultTheme.of(fontFamily),
            project: {
                isPlaying: project.isPlaying,
                sidechainLabel: pointer => project.sidechainLabel(pointer),
                keyAt: position => project.keyAt(position),
                subscribeToKeys: observer => project.subscribeToKeys(observer),
                chordAt: position => project.chordAt(position),
                subscribeToChords: observer => project.subscribeToChords(observer),
                grooveName: pointer => project.grooveName(pointer),
                override: (key, value) => send({type: "override", key, value}),
                audioFileSeconds: pointer => project.audioFileSeconds(pointer),
                audioFile: pointer => project.audioFile(pointer),
                subscribeAudioFile: (pointer, observer) => project.subscribeAudioFile(pointer, observer),
                sampleRate,
                position: project.position,
                nextBar: () => project.nextBar(),
                integers: (key, procedure) => project.stream("integers", key, procedure,
                    (values): values is Int32Array => values instanceof Int32Array),
                floats: (key, procedure) => project.stream("floats", key, procedure,
                    (values): values is Float32Array => values instanceof Float32Array),
                float: (key, procedure) => project.stream("float", key, procedure,
                    (value): value is number => typeof value === "number"),
                audition: (pitch, velocity, duration) => project.audition(pitch, velocity, duration),
                savePreset: spec => project.savePreset(spec),
                padKey: () => project.padKey(),
                tempoAt: position => project.tempoAt(position),
                subscribeToTempo: observer => project.subscribeToTempo(observer),
                noteName: note => project.noteName(note),
                subscribeToUpdates: observer => project.subscribeToUpdates(observer),
                isNoteOn: key => project.isNoteOn(key),
                subscribeToNotes: observer => project.subscribeToNotes(observer),
                bpm: project.bpm,
                previewSample: pointer => send({type: "preview-sample", key: pointerKeyOf(pointer)}),
                stopPreview: () => send({type: "stop-preview"}),
                useSample: sample => {
                    files.samples.set(sample.uuid, sample)
                    return sample.uuid
                },
                sampleFrames: pointer => project.sampleFrames(pointer),
                exportNotes: (name, duration, notes, target) => project.exportNotes(name, duration, notes, target),
                selectedNotes: () => project.selectedNotes()
            },
            boxes: {
                ...boxes,
                // an audio file is no box of the replica, the studio checks the target
                refer: (pointer, target) => {
                    if (typeof target === "string" && replica.graph.findBox(UUID.parse(target)).isEmpty()) {
                        pointerOf(pointer).targetAddress = Option.wrap(Address.compose(UUID.parse(target)))
                    } else {
                        boxes.refer(pointer, target)
                    }
                },
                releaseSample: uuid => {files.releases.add(uuid)}
            },
            clipboard: project.clipboard,
            shortcuts: project.shortcuts,
            services: {
                select: spec => project.select(spec),
                soundfontReader: () => panic("services.soundfontReader returns a parser, in a frame use services.readSoundfont"),
                readSoundfont: data => project.readSoundfont(data),
                openFiles: options => project.openFiles(options),
                saveFile: (data, options) => project.saveFile(data, options),
                importSample: (name, data) => project.services(id => send({type: "import-sample", id, name, data}))
                    .then(samples => samples.at(0) ?? panic(`${name} was not imported`)),
                fileSamples: (folder, samples) => project.services(id => send({type: "file-samples", id, folder, samples})).then(EmptyExec),
                importFiles: files => project.services(id => send({type: "import-files", id, files}))
            },
            edit,
            mark,
            revert,
            development,
            wasmWorker: file => lifecycle.own(project.wasmWorker(file)),
            scope: () => {
                const scope = lifecycle.own(new Terminator())
                return {context: create({...construct, lifecycle: scope, root: false}), terminate: () => scope.terminate()}
            }
        }
        return context
    }
}
