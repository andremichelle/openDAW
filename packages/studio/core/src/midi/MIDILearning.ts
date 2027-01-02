import {
    asDefined,
    asInstanceOf,
    DefaultObservableValue,
    Errors,
    int,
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
import {AnimationFrame} from "@opendaw/lib-dom"
import {MIDIControllerBox} from "@opendaw/studio-boxes"
import {MIDIMappingTransform} from "./MIDIMappingTransform"
import {MIDIMappingState} from "./MIDIMappingState"

interface MIDIConnection {
    box: MIDIControllerBox
    deliver: Procedure<int>
    subscription: Subscription
}

const AnyChannel = -1

const readControl = (data: Uint8Array): Option<readonly [int, int]> => MidiData.isController(data)
    ? Option.wrap([MidiData.readParam1(data), MidiData.readParam2(data)] as const)
    : MidiData.isChannelPressure(data) ? Option.wrap([MidiData.ChannelPressureControlId, MidiData.readParam1(data)] as const) : Option.None

export type MIDIMappableField = PrimitiveField<PrimitiveValues, Pointers.MIDIControl | Pointers>

const accepts = (box: MIDIControllerBox, deviceId: string, channel: int, controlId: int): boolean => {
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
        this.#terminator.own(this.mapMode.subscribe(owner => {
            if (!owner.getValue()) {this.mapTarget.clear()}
        }))
        const targetLifecycle = this.#terminator.own(new Terminator())
        this.#terminator.own(this.mapTarget.subscribe(target => {
            targetLifecycle.terminate()
            target.ifSome(field => targetLifecycle.own(field.box.subscribeDeletion(() => this.mapTarget.clear())))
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
                const {subscription, deliver} = this.#registerMIDIControllerBox(box)
                this.#connections.add({box, subscription, deliver})
                this.#changes.notify()
            },
            onRemoved: ({box: {address}}) => {
                this.#connections.removeByKey(address).subscription.terminate()
                this.#changes.notify()
            }
        }))
    }

    get numberOfConnections(): int {return this.#connections.size()}

    controllerBoxes(): ReadonlyArray<MIDIControllerBox> {return this.#connections.values().map(({box}) => box)}

    subscribeChanges(observer: Observer<void>): Subscription {return this.#changes.subscribe(observer)}

    receive(data: Uint8Array, deviceId: string): void {
        const control = readControl(data)
        if (control.isEmpty()) {return}
        const channel = MidiData.readChannel(data)
        const [controlId, value] = control.unwrap()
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

    hasMidiConnection(address: Address): boolean {
        return this.#findConnectionByParameterAddress(address).nonEmpty()
    }

    forgetMidiConnection(address: Address) {
        const connection = this.#findConnectionByParameterAddress(address).unwrap("No connection to forget")
        this.#project.editing.modify(() => asDefined(connection).box.delete())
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
            readControl(data).ifSome(([controlId]) => {
                learnLifecycle.terminate()
                abortController.abort(Errors.AbortError)
                this.#bind(field, deviceId, MidiData.readChannel(data), controlId)
                this.receive(data, deviceId)
            })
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
                init(box)
                return box
            }
        })).unwrap("Could not create MIDIControllerBox")
    }

    #bind(field: MIDIMappableField, deviceId: string, channel: int, controlId: int): void {
        // the parameter's device may have been deleted while it was the target
        if (!field.box.isAttached()) {return}
        this.createMapping(field, box => {
            box.deviceId.setValue(deviceId)
            if (box.filterDeviceId.getValue() !== "") {box.filterDeviceId.setValue(deviceId)}
            box.deviceChannel.setValue(channel)
            box.controlId.setValue(controlId)
        })
    }

    #registerMIDIControllerBox(box: MIDIControllerBox): {subscription: Subscription, deliver: Procedure<int>} {
        const address = box.parameter.targetAddress.unwrap("No parameter address")
        const adapter = this.#project.parameterFieldAdapters.get(address)
        const {editing} = this.#project
        const registration = adapter.registerMidiControl()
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
        return {
            subscription: {
                terminate: () => {
                    pendingValue = null
                    registration.terminate()
                }
            }, deliver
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