import {
    asDefined,
    asInstanceOf,
    DefaultObservableValue,
    Errors,
    Exec,
    int,
    MIDIControlSource,
    MutableObservableOption,
    isDefined,
    Notifier,
    Nullable,
    Observer,
    Option,
    Procedure,
    RuntimeNotifier,
    SortedSet,
    Subscription,
    Terminable,
    Terminator,
    unitValue,
    UUID
} from "@opendaw/lib-std"
import {Address, Field, PrimitiveField, PrimitiveValues} from "@opendaw/lib-box"
import {MidiData} from "@opendaw/lib-midi"
import {Pointers} from "@opendaw/studio-enums"
import {Project} from "../project"
import {MidiDevices} from "./MidiDevices"
import {AnimationFrame, Events, Key, Keyboard, Shortcut, ShortcutManager} from "@opendaw/lib-dom"
import {MIDIControllerBox} from "@opendaw/studio-boxes"
import {MIDIMappingTransform} from "./MIDIMappingTransform"
import {MIDIMappingState} from "./MIDIMappingState"
import {MIDIKeyMode} from "./MIDIKeyMode"
import {MIDITakeover} from "./MIDITakeover"
import {MIDIEncoding} from "./MIDIEncoding"

interface MIDIConnection {
    box: MIDIControllerBox
    deliver: Procedure<int>
    toggle: Exec
    subscription: Subscription
}

const AnyChannel = -1

export type MIDIMappableField = PrimitiveField<PrimitiveValues, Pointers.MIDIControl | Pointers>

const isKeyBox = (box: MIDIControllerBox): boolean => box.keyCode.getValue() !== ""

const plainKeyOf = (event: KeyboardEvent): Option<Shortcut> => {
    if (event.code === Key.Escape || event.repeat || Events.isTextInput(event.target)
        || Keyboard.isControlKey(event) || event.shiftKey || event.altKey) {return Option.None}
    return Shortcut.fromEvent(event)
}

const notifyKeyInUse = (headline: string, key: Shortcut): Promise<void> =>
    RuntimeNotifier.info({headline, message: `'${key.format().join("")}' is already used by a shortcut.`})

const accepts = (box: MIDIControllerBox, deviceId: string, channel: int, controlId: int): boolean => {
    if (isKeyBox(box)) {return false}
    if (box.controlId.getValue() !== controlId) {return false}
    const boxChannel = box.deviceChannel.getValue()
    if (boxChannel !== AnyChannel && boxChannel !== channel) {return false}
    const filterDeviceId = box.filterDeviceId.getValue()
    return filterDeviceId === "" || filterDeviceId === deviceId
}

export class MIDILearning implements Terminable {
    readonly #terminator = new Terminator()

    readonly #project: Project
    readonly #connections: SortedSet<Address, MIDIConnection>
    readonly #changes: Notifier<void>

    readonly mapMode: DefaultObservableValue<boolean>
    readonly mapTarget: MutableObservableOption<MIDIMappableField>

    #optMIDIContollers: Option<Field<Pointers.MIDIControllers>> = Option.None
    #optFieldSubscription: Option<Subscription> = Option.None

    constructor(project: Project) {
        this.#project = project
        this.#connections = Address.newSet<MIDIConnection>(connection => connection.box.address)
        this.#changes = this.#terminator.own(new Notifier<void>())
        this.mapMode = this.#terminator.own(new DefaultObservableValue<boolean>(false))
        this.mapTarget = this.#terminator.own(new MutableObservableOption<MIDIMappableField>())
        const mapKeyLifecycle = this.#terminator.own(new Terminator())
        this.#terminator.own(this.mapMode.subscribe(owner => {
            mapKeyLifecycle.terminate()
            if (owner.getValue()) {
                mapKeyLifecycle.own(Events.subscribe(window, "keydown",
                    (event: KeyboardEvent) => this.#mapKeyDown(event), {capture: true}))
            } else {
                this.mapTarget.clear()
            }
        }))
        this.#terminator.own(MidiDevices.subscribeMessageEvents((event: MIDIMessageEvent) => {
            if (!isDefined(event.data)) {return}
            this.receive(event.data, event.target instanceof MIDIInput ? event.target.id : "")
        }))
    }

    followUser(field: Field<Pointers.MIDIControllers>): void {
        this.#killAllConnections()
        this.#optFieldSubscription.ifSome(subscription => subscription.terminate())
        this.#optFieldSubscription = Option.None
        this.#optMIDIContollers = Option.wrap(field)
        this.#optFieldSubscription = Option.wrap(field.pointerHub.catchupAndSubscribe({
            onAdded: ({box: anyBox}) => {
                const box = asInstanceOf(anyBox, MIDIControllerBox)
                const {subscription, deliver, toggle} = this.#registerMIDIControllerBox(box)
                this.#connections.add({box, subscription, deliver, toggle})
                this.#changes.notify()
            },
            onRemoved: ({box: {address}}) => {
                this.#connections.removeByKey(address).subscription.terminate()
                this.#changes.notify()
            }
        }))
    }

    get numberOfConnections(): int {return this.controllerBoxes().length}

    controllerBoxes(): ReadonlyArray<MIDIControllerBox> {
        return this.mappingBoxes().filter(box => !isKeyBox(box))
    }

    mappingBoxes(): ReadonlyArray<MIDIControllerBox> {return this.#connections.values().map(({box}) => box)}

    subscribeChanges(observer: Observer<void>): Subscription {return this.#changes.subscribe(observer)}

    receive(data: Uint8Array, deviceId: string): void {
        if (!MidiData.isController(data)) {return}
        const channel = MidiData.readChannel(data)
        const controlId = MidiData.readParam1(data)
        const value = MidiData.readParam2(data)
        if (this.mapMode.getValue()) {
            this.mapTarget.ifSome(field => {
                const bound = this.#findConnectionByParameterAddress(field.address)
                    .mapOr(({box}) => accepts(box, deviceId, channel, controlId), false)
                if (!bound) {this.#bind(field, deviceId, channel, controlId)}
                this.mapTarget.clear()
            })
        }
        this.#connections.values()
            .filter(({box}) => accepts(box, deviceId, channel, controlId))
            .forEach(({deliver}) => deliver(value))
    }

    receiveKey(code: string, pressed: boolean): boolean {
        const connections = this.#connections.values().filter(({box}) => box.keyCode.getValue() === code)
        connections.forEach(({box, deliver, toggle}) => {
            if (box.keyMode.getValue() === MIDIKeyMode.Momentary) {
                deliver(pressed ? 127 : 0)
            } else if (pressed) {
                toggle()
            }
        })
        return connections.length > 0
    }

    mapKey(key: Shortcut): boolean {
        if (!this.mapMode.getValue()) {return false}
        return this.mapTarget.match({
            none: () => false,
            some: field => {
                if (ShortcutManager.get().hasConflict(key)) {
                    notifyKeyInUse("Map Key", key).finally()
                } else {
                    this.bindKey(field, key.code)
                    this.mapTarget.clear()
                }
                return true
            }
        })
    }

    hasMidiConnection(address: Address): boolean {
        return this.#findConnectionByParameterAddress(address).mapOr(({box}) => !isKeyBox(box), false)
    }

    hasKeyConnection(address: Address): boolean {
        return this.#findConnectionByParameterAddress(address).mapOr(({box}) => isKeyBox(box), false)
    }

    forgetMidiConnection(address: Address) {
        const connection = this.#findConnectionByParameterAddress(address).unwrap("No connection to forget")
        this.#project.editing.modify(() => asDefined(connection).box.delete())
    }

    forgetKeyConnection(address: Address) {this.forgetMidiConnection(address)}

    keyMode(address: Address): Option<MIDIKeyMode> {
        return this.#findConnectionByParameterAddress(address)
            .flatMap(({box}) => isKeyBox(box) ? Option.wrap(box.keyMode.getValue()) : Option.None)
    }

    setKeyMode(address: Address, mode: MIDIKeyMode): void {
        const connection = this.#findConnectionByParameterAddress(address).unwrap("No connection to change")
        this.#project.editing.modify(() => connection.box.keyMode.setValue(mode))
    }

    bindKey(field: MIDIMappableField, code: string): MIDIControllerBox {
        return this.createMapping(field, box => {
            box.keyCode.setValue(code)
            box.takeover.setValue(MIDITakeover.Jump)
            box.encoding.setValue(MIDIEncoding.Absolute)
        })
    }

    async learnKey(field: MIDIMappableField) {
        if (this.#optMIDIContollers.isEmpty()) {
            return RuntimeNotifier.info({headline: "Learn Key...", message: "No user accepting key controls."})
        }
        const learnLifecycle = this.#terminator.spawn()
        const abortController = new AbortController()
        learnLifecycle.own(Events.subscribe(window, "keydown", (event: KeyboardEvent) => plainKeyOf(event).ifSome(key => {
            event.preventDefault()
            event.stopImmediatePropagation()
            learnLifecycle.terminate()
            abortController.abort(Errors.AbortError)
            if (ShortcutManager.get().hasConflict(key)) {
                notifyKeyInUse("Learn Key...", key).finally()
            } else {
                this.bindKey(field, key.code)
            }
        }), {capture: true}))
        return RuntimeNotifier.info({
            headline: "Learn Key...",
            message: "Press a key on your computer keyboard...",
            okText: "Cancel",
            abortSignal: abortController.signal
        }).then(() => learnLifecycle.terminate(), Errors.CatchAbort)
    }

    async learnMIDIControls(field: MIDIMappableField) {
        if (this.#optMIDIContollers.isEmpty()) {
            return RuntimeNotifier.info({
                headline: "Learn Midi Controller...",
                message: "No user accepting midi controls."
            })
        }
        if (!MidiDevices.canRequestMidiAccess()) {return}
        await MidiDevices.requestPermission()
        const learnLifecycle = this.#terminator.spawn()
        const abortController = new AbortController()
        learnLifecycle.own(MidiDevices.subscribeMessageEvents((event: MIDIMessageEvent) => {
            const data = event.data
            if (!isDefined(data)) {return}
            const deviceId = event.target instanceof MIDIInput ? event.target.id : ""
            if (MidiData.isController(data)) {
                learnLifecycle.terminate()
                abortController.abort(Errors.AbortError)
                this.#bind(field, deviceId, MidiData.readChannel(data), MidiData.readParam1(data))
                this.receive(data, deviceId)
            }
        }))
        return RuntimeNotifier.info({
            headline: "Learn Midi Controller...",
            message: "Turn a controller on your midi-device...",
            okText: "Cancel",
            abortSignal: abortController.signal
        }).then(() => learnLifecycle.terminate(), Errors.CatchAbort)
    }

    terminate(): void {
        this.#killAllConnections()
        this.#terminator.terminate()
    }

    createMapping(field: MIDIMappableField, init: Procedure<MIDIControllerBox>): MIDIControllerBox {
        const midiControllersField = this.#optMIDIContollers.unwrap("No user accepting midi controls")
        return this.#project.editing.modify(() => this.#findConnectionByParameterAddress(field.address).match({
            none: () => MIDIControllerBox.create(this.#project.boxGraph, UUID.generate(), box => {
                box.controllers.refer(midiControllersField)
                box.parameter.refer(field)
                init(box)
            }),
            some: ({box}) => {
                box.keyCode.setValue("")
                init(box)
                return box
            }
        })).unwrap("Could not create MIDIControllerBox")
    }

    #bind(field: MIDIMappableField, deviceId: string, channel: int, controlId: int): MIDIControllerBox {
        return this.createMapping(field, box => {
            box.deviceId.setValue(deviceId)
            if (box.filterDeviceId.getValue() !== "") {box.filterDeviceId.setValue(deviceId)}
            box.deviceChannel.setValue(channel)
            box.controlId.setValue(controlId)
        })
    }

    #mapKeyDown(event: KeyboardEvent): void {
        if (this.mapTarget.isEmpty() || Events.isTextInput(event.target)
            || isDefined(document.querySelector("dialog[open]"))) {return}
        if (event.code === Key.Escape) {
            this.mapTarget.clear()
        } else if (!plainKeyOf(event).mapOr(key => this.mapKey(key), false)) {
            return
        }
        event.preventDefault()
        event.stopImmediatePropagation()
    }

    #registerMIDIControllerBox(box: MIDIControllerBox): Omit<MIDIConnection, "box"> {
        const address = box.parameter.targetAddress.unwrap("No parameter address")
        const adapter = this.#project.parameterFieldAdapters.get(address)
        const {editing} = this.#project
        const sourceOf = (): MIDIControlSource => isKeyBox(box) ? "key" : "midi"
        const registered = {source: sourceOf()}
        const registration = new Terminator()
        registration.own(adapter.registerMidiControl(registered.source))
        const kindSubscription = box.keyCode.subscribe(() => {
            if (sourceOf() === registered.source) {return}
            registered.source = sourceOf()
            registration.terminate()
            registration.own(adapter.registerMidiControl(registered.source))
            this.#changes.notify()
        })
        const state = new MIDIMappingState()
        let pendingValue: Nullable<unitValue> = null
        const update = (value: unitValue) => {
            editing.modify(() => adapter.setUnitValue(value), false)
            state.lastApplied = adapter.getUnitValue()
        }
        const deliver = (value: int) => {
            const current = pendingValue ?? adapter.getUnitValue()
            MIDIMappingTransform.apply({
                min: box.min.getValue(),
                max: box.max.getValue(),
                takeover: box.takeover.getValue(),
                encoding: box.encoding.getValue()
            }, state, value, current).ifSome(next => {
                if (isDefined(pendingValue)) {
                    pendingValue = next
                    return
                }
                update(next)
                pendingValue = next
                AnimationFrame.once(() => {
                    if (isDefined(pendingValue)) {
                        update(pendingValue)
                        pendingValue = null
                    }
                })
            })
        }
        const toggle = () => {
            const current = pendingValue ?? adapter.getUnitValue()
            const min = box.min.getValue()
            const max = box.max.getValue()
            deliver(Math.abs(current - max) < Math.abs(current - min) ? 0 : 127)
        }
        return {
            subscription: {
                terminate: () => {
                    pendingValue = null
                    kindSubscription.terminate()
                    registration.terminate()
                }
            }, deliver, toggle
        }
    }

    #killAllConnections(): void {
        this.#connections.forEach(({subscription}) => subscription.terminate())
        this.#connections.clear()
    }

    #findConnectionByParameterAddress(address: Address): Option<MIDIConnection> {
        return Option.wrap(this.#connections.values().find(({box}) =>
            box.parameter.targetAddress.mapOr(target => target.equals(address), false)))
    }
}