import {
    asDefined, asInstanceOf, DefaultObservableValue, Exec, isDefined, Optional, panic, Procedure, Terminator
} from "@opendaw/lib-std"
import {Events} from "@opendaw/lib-dom"
import {
    BooleanField, DeviceSchemaBox, Field, Float32Field, Int32Field, PointerField, PointerTypes, PrimitiveField, SchemaBox, StringField
} from "@opendaw/lib-box"
import {PluginBoxes, PluginEditorContext, SchemaParameters} from "@opendaw/studio-adapters"
import {ControlSourceIndicator, DefaultTheme, Edits, RelativeUnitValueDragging, UiHost} from "@opendaw/plugin-ui"
import {createElement} from "@opendaw/lib-jsx"
import {FrameProtocol} from "./FrameProtocol"
import {FrameParameter} from "./FrameParameter"
import {FrameReplica} from "./FrameReplica"
import {FrameOverlays} from "./FrameOverlays"

type Construct = {
    readonly lifecycle: Terminator
    readonly replica: FrameReplica
    readonly box: DeviceSchemaBox
    readonly ownTypes: ReadonlyArray<string>
    readonly parameters: FrameContext.Parameters
    readonly project: FrameContext.ProjectValues
    readonly sampleRate: number
    readonly fontFamily: string
    readonly send: Procedure<FrameProtocol.FrameMessage>
    readonly overlays: FrameOverlays
}

// The editor context inside a frame: reads the replica, edits it and sends the edit to the studio
export namespace FrameContext {
    export type Parameters = {
        readonly numbers: ReadonlyArray<FrameParameter<number>>
        readonly booleans: ReadonlyArray<FrameParameter<boolean>>
    }
    export type ProjectValues = {
        readonly isPlaying: DefaultObservableValue<boolean>
        readonly position: DefaultObservableValue<number>
        readonly bpm: DefaultObservableValue<number>
    }

    const unavailable = (name: string): never => panic(`${name} is not available in a frame yet`)

    export const parametersOf = (box: SchemaBox, replica: FrameReplica): Parameters => {
        const numbers: Array<FrameParameter<number>> = []
        const booleans: Array<FrameParameter<boolean>> = []
        const notePosition = (key: string, position: number) => replica.notePosition(key, position)
        SchemaParameters.describe(box).forEach(description => {
            if (description.type === "boolean") {
                const {field, valueMapping, stringMapping, name} = description
                booleans.push(new FrameParameter({field, valueMapping, stringMapping, name, anchor: undefined, notePosition}))
            } else {
                const {field, valueMapping, stringMapping, name, anchor} = description
                numbers.push(new FrameParameter({field, valueMapping, stringMapping, name, anchor, notePosition}))
            }
        })
        return {numbers, booleans}
    }

    export const create = ({lifecycle, replica, box, ownTypes, parameters, project, sampleRate, fontFamily, send, overlays}: Construct)
        : PluginEditorContext => {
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
        const edit = (procedure: Exec, mark: boolean = true): void => replica.record(procedure).ifSome(({tasks, positions}) => {
            if (tasks.length === 0) {return}
            send({type: "transaction", tasks, mark, positions: Array.from(positions, ([key, position]) => ({key, position}))})
        })
        const mark = (): void => send({type: "mark"})
        const revert = (): void => send({type: "revert"})
        const edits = Edits.of({edit, mark, revert})
        const mapMode = new DefaultObservableValue(false)
        const keyOf = (parameter: PluginEditorContext.Parameter<number> | PluginEditorContext.Parameter<boolean>): string =>
            parameter instanceof FrameParameter ? parameter.key : panic(`${parameter.name} is no parameter of ${box.name}`)
        const isBooleanParameter = (parameter: PluginEditorContext.Parameter<number> | PluginEditorContext.Parameter<boolean>)
            : parameter is PluginEditorContext.Parameter<boolean> => typeof parameter.getValue() === "boolean"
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
                soundfont: () => unavailable("ui.soundfont"),
                neuralAmpModel: () => unavailable("ui.neuralAmpModel"),
                openMenu: (anchor, entries) => {overlays.openMenu(anchor, entries)},
                sidechainEntries: () => unavailable("ui.sidechainEntries"),
                sampleDropZone: () => unavailable("ui.sampleDropZone"),
                libraryMenu: () => unavailable("ui.libraryMenu"),
                sampleTarget: () => unavailable("ui.sampleTarget"),
                deviceMenu: () => unavailable("ui.deviceMenu"),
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
                automationEntries: () => unavailable("ui.automationEntries"),
                contextMenu: (element, entries, exclusive) =>
                    overlays.contextMenu(element, client => ({type: "entries", entries: entries(client)}), exclusive),
                tooltip: (element, text) => UiHost.get().tooltip(element, () => {
                    const rect = element.getBoundingClientRect()
                    return {clientX: rect.left, clientY: rect.bottom + 8, text: text()}
                }),
                grooveEditor: () => unavailable("ui.grooveEditor"),
                notify: () => unavailable("ui.notify"),
                sampleDrop: () => unavailable("ui.sampleDrop"),
                window: () => unavailable("ui.window"),
                header: () => unavailable("ui.header"),
                sampleSource: () => unavailable("ui.sampleSource"),
                dialog: () => unavailable("ui.dialog"),
                isParameter: (target): target is PluginEditorContext.Parameter<number> | PluginEditorContext.Parameter<boolean> =>
                    target instanceof FrameParameter,
                isValue: (target): target is PluginEditorContext.Value<number> | PluginEditorContext.Value<boolean> | PluginEditorContext.Value<string> =>
                    target instanceof Int32Field || target instanceof Float32Field || target instanceof BooleanField || target instanceof StringField,
                grooveEntries: () => unavailable("ui.grooveEntries"),
                grooveName: () => unavailable("ui.grooveName")
            },
            theme: DefaultTheme.of(fontFamily),
            project: {
                isPlaying: project.isPlaying,
                sidechainLabel: () => unavailable("project.sidechainLabel"),
                keyAt: () => unavailable("project.keyAt"),
                subscribeToKeys: () => unavailable("project.subscribeToKeys"),
                chordAt: () => unavailable("project.chordAt"),
                subscribeToChords: () => unavailable("project.subscribeToChords"),
                grooveName: () => unavailable("project.grooveName"),
                override: () => unavailable("project.override"),
                audioFileSeconds: () => unavailable("project.audioFileSeconds"),
                audioFile: () => unavailable("project.audioFile"),
                subscribeAudioFile: () => unavailable("project.subscribeAudioFile"),
                sampleRate,
                position: project.position,
                nextBar: () => unavailable("project.nextBar"),
                integers: () => unavailable("project.integers"),
                floats: () => unavailable("project.floats"),
                float: () => unavailable("project.float"),
                audition: () => unavailable("project.audition"),
                savePreset: () => unavailable("project.savePreset"),
                padKey: () => unavailable("project.padKey"),
                tempoAt: () => unavailable("project.tempoAt"),
                subscribeToTempo: () => unavailable("project.subscribeToTempo"),
                noteName: () => unavailable("project.noteName"),
                subscribeToUpdates: () => unavailable("project.subscribeToUpdates"),
                isNoteOn: () => unavailable("project.isNoteOn"),
                subscribeToNotes: () => unavailable("project.subscribeToNotes"),
                bpm: project.bpm,
                previewSample: () => unavailable("project.previewSample"),
                stopPreview: () => unavailable("project.stopPreview"),
                useSample: () => unavailable("project.useSample"),
                sampleFrames: () => unavailable("project.sampleFrames"),
                exportNotes: () => unavailable("project.exportNotes"),
                selectedNotes: () => unavailable("project.selectedNotes")
            },
            boxes: {...PluginBoxes.access(replica.graph, ownTypes), releaseSample: () => unavailable("boxes.releaseSample")},
            clipboard: {
                write: () => unavailable("clipboard.write"),
                install: () => unavailable("clipboard.install"),
                pastable: () => unavailable("clipboard.pastable"),
                paste: () => unavailable("clipboard.paste"),
                matches: () => unavailable("clipboard.matches"),
                writeBytes: () => unavailable("clipboard.writeBytes"),
                readBytes: () => unavailable("clipboard.readBytes")
            },
            shortcuts: {on: () => unavailable("shortcuts.on")},
            services: {
                select: () => unavailable("services.select"),
                soundfontReader: () => unavailable("services.soundfontReader"),
                importSample: () => unavailable("services.importSample"),
                fileSamples: () => unavailable("services.fileSamples"),
                importFiles: () => unavailable("services.importFiles")
            },
            edit,
            mark,
            revert,
            wasmWorker: () => unavailable("wasmWorker"),
            scope: () => unavailable("scope")
        }
        return context
    }
}
