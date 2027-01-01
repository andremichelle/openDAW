import {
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
import {GlobalMIDIMappings} from "./GlobalMIDIMappings"
import {AudioUnitBoxAdapter, AutomatableParameterFieldAdapter} from "@opendaw/studio-adapters"

type ControllerSettings = Pick<GlobalMIDIMappings.Entry,
    "filterDeviceId" | "channel" | "controlId" | "min" | "max" | "takeover" | "encoding">

interface MIDIConnection {
    box: MIDIControllerBox
    deliver: Procedure<int>
    subscription: Subscription
}

const AnyChannel = -1

export type MIDIMappableField = PrimitiveField<PrimitiveValues, Pointers.MIDIControl | Pointers>

const matches = (settings: Pick<ControllerSettings, "filterDeviceId" | "channel" | "controlId">,
                 deviceId: string, channel: int, controlId: int): boolean =>
    settings.controlId === controlId
    && (settings.channel === AnyChannel || settings.channel === channel)
    && (settings.filterDeviceId === "" || settings.filterDeviceId === deviceId)

const accepts = (box: MIDIControllerBox, deviceId: string, channel: int, controlId: int): boolean => matches({
    controlId: box.controlId.getValue(),
    channel: box.deviceChannel.getValue(),
    filterDeviceId: box.filterDeviceId.getValue()
}, deviceId, channel, controlId)

export class MIDILearning implements Terminable {
    readonly #terminator = new Terminator()

    readonly #project: Project
    readonly #connections: SortedSet<Address, MIDIConnection>
    readonly #changes: Notifier<void>
    readonly #globals = new Map<string, {key: string, deliver: Procedure<int>}>()
    // the track chosen for a global mapping, kept until the tracks change
    readonly #globalTracks = new Map<string, {tracks: string, unit: AudioUnitBoxAdapter}>()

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
        const own = this.#connections.values().filter(({box}) => accepts(box, deviceId, channel, controlId))
        own.forEach(({deliver}) => deliver(value))
        // a controller the project maps itself is not shared with the global mappings
        if (own.length === 0 && !this.mapMode.getValue()) {
            this.#deliverGlobal(deviceId, channel, controlId, value)
        }
    }

    /**
     * The global mappings in effect in this project: their track and setting exist,
     * and the project maps neither the setting nor the controller itself.
     */
    globalMappings(): ReadonlyArray<{entry: GlobalMIDIMappings.Entry} & GlobalMIDIMappings.Resolved> {
        if (this.#optMIDIContollers.isEmpty()) {return []}
        const ranks: Record<GlobalMIDIMappings.Match, int> = {name: 0, wave: 1, position: 2}
        const taken = new Set<string>()
        return GlobalMIDIMappings.list()
            .flatMap(entry => this.#resolveGlobal(entry.slot)
                .mapOr(resolved => [{entry, ...resolved}], []))
            .sort((a, b) => ranks[a.match] - ranks[b.match])
            .filter(({entry, adapter}) => {
                const {filterDeviceId, channel, controlId} = entry
                // several mappings may end up on the same setting, the best matching one drives it
                const key = `${adapter.address.toString()} ${filterDeviceId} ${channel} ${controlId}`
                if (taken.has(key) || this.hasMidiConnection(adapter.address)
                    || GlobalMIDIMappings.isOff(this.#project, adapter.address)
                    || this.#connections.values()
                        .some(({box}) => accepts(box, filterDeviceId, channel, controlId))) {return false}
                taken.add(key)
                return true
            })
    }

    /** Moves a global mapping into this project, so no other project uses it anymore */
    keepInProjectOnly(entry: GlobalMIDIMappings.Entry, field: MIDIMappableField): void {
        this.createMapping(field, box => {
            box.deviceId.setValue(entry.filterDeviceId)
            box.filterDeviceId.setValue(entry.filterDeviceId)
            box.deviceChannel.setValue(entry.channel)
            box.controlId.setValue(entry.controlId)
            box.min.setValue(entry.min)
            box.max.setValue(entry.max)
            box.takeover.setValue(entry.takeover)
            box.encoding.setValue(entry.encoding)
        })
        GlobalMIDIMappings.remove(entry.slot)
    }

    hasMidiConnection(address: Address): boolean {
        return this.#findConnectionByParameterAddress(address).nonEmpty()
    }

    /** Whether any mapping drives the setting, one of the project or a global one */
    isMidiControlled(address: Address): boolean {
        return this.hasMidiConnection(address)
            || this.globalMappings().some(({adapter}) => adapter.address.equals(address))
    }

    /** Stops the setting from being controlled in this project, other projects keep the global mappings */
    forgetMidiConnection(address: Address) {
        this.switchOffGlobal(address)
        this.#findConnectionByParameterAddress(address)
            .ifSome(({box}) => this.#project.editing.modify(() => box.delete()))
    }

    /** Does nothing if no global mapping would drive the setting */
    switchOffGlobal(address: Address): void {
        if (GlobalMIDIMappings.list().some(entry => this.#drives(entry, address))) {
            GlobalMIDIMappings.setOff(this.#project, address, true)
        }
    }

    isSwitchedOff(entry: GlobalMIDIMappings.Entry): boolean {
        return this.#resolveGlobal(entry.slot)
            .mapOr(({adapter}) => GlobalMIDIMappings.isOff(this.#project, adapter.address), false)
    }

    switchOn(entry: GlobalMIDIMappings.Entry): void {
        this.#resolveGlobal(entry.slot)
            .ifSome(({adapter}) => GlobalMIDIMappings.setOff(this.#project, adapter.address, false))
    }

    #drives(entry: GlobalMIDIMappings.Entry, address: Address): boolean {
        return this.#resolveGlobal(entry.slot).mapOr(({adapter}) => adapter.address.equals(address), false)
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
        const registration = adapter.registerMidiControl()
        const {deliver, cancel} = this.#createDelivery(adapter, () => ({
            min: box.min.getValue(),
            max: box.max.getValue(),
            takeover: box.takeover.getValue(),
            encoding: box.encoding.getValue()
        }))
        return {
            subscription: {
                terminate: () => {
                    cancel()
                    registration.terminate()
                }
            }, deliver
        }
    }

    #createDelivery(adapter: AutomatableParameterFieldAdapter,
                    settings: () => MIDIMappingTransform.Settings): {deliver: Procedure<int>, cancel: () => void} {
        const {editing} = this.#project
        const state = new MIDIMappingState()
        let pendingValue: Nullable<unitValue> = null
        const update = (value: unitValue) => {
            editing.modify(() => adapter.setUnitValue(value), false)
            state.lastApplied = adapter.getUnitValue()
        }
        const deliver = (value: int) => {
            const current = pendingValue ?? adapter.getUnitValue()
            MIDIMappingTransform.apply(settings(), state, value, current).ifSome(next => {
                if (isDefined(pendingValue)) {
                    pendingValue = next
                    return
                }
                update(next)
                pendingValue = next
                AnimationFrame.once(() => {
                    if (isDefined(pendingValue) && adapter.field.box.isAttached()) {update(pendingValue)}
                    pendingValue = null
                })
            })
        }
        return {deliver, cancel: () => pendingValue = null}
    }

    #deliverGlobal(deviceId: string, channel: int, controlId: int, value: int): void {
        const driven = new Set<string>()
        this.globalMappings()
            .filter(({entry}) => matches(entry, deviceId, channel, controlId))
            .forEach(({entry, adapter}) => {
                const target = adapter.address.toString()
                if (driven.has(target)) {return}
                driven.add(target)
                const id = GlobalMIDIMappings.idOf(entry.slot)
                // a new delivery when another object is matched or the mapping was changed
                const key = `${target} ${JSON.stringify(entry)}`
                let delivery = this.#globals.get(id)
                if (delivery?.key !== key) {
                    delivery = {key, deliver: this.#createDelivery(adapter, () => entry).deliver}
                    this.#globals.set(id, delivery)
                }
                delivery.deliver(value)
            })
    }

    #resolveGlobal(slot: GlobalMIDIMappings.Slot): Option<GlobalMIDIMappings.Resolved> {
        const tracks = GlobalMIDIMappings.unitsOfType(this.#project, slot.unit)
            .map(unit => `${unit.address.toString()} ${unit.label}`).join("|")
        const id = GlobalMIDIMappings.trackIdOf(slot)
        const chosen = this.#globalTracks.get(id)
        const resolved = GlobalMIDIMappings.resolve(this.#project, slot,
            chosen?.tracks === tracks ? chosen.unit : undefined)
        resolved.ifSome(({unit}) => this.#globalTracks.set(id, {tracks, unit}))
        return resolved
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