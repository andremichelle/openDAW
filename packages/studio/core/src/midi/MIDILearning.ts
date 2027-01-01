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
    Provider,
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
import {MIDIMapping} from "./MIDIMapping"
import {AudioUnitBoxAdapter, AutomatableParameterFieldAdapter} from "@opendaw/studio-adapters"

/** A setting driven by a controller, wherever the mapping is stored */
interface MIDIConnection {
    adapter: AutomatableParameterFieldAdapter
    mapping: Provider<MIDIMapping>
    deliver: Procedure<int>
    subscription: Subscription
}

type ProjectConnection = MIDIConnection & { box: MIDIControllerBox }

type GlobalConnection = MIDIConnection & { entry: GlobalMIDIMappings.Entry, match: GlobalMIDIMappings.Match }

const AnyChannel = -1

export type MIDIMappableField = PrimitiveField<PrimitiveValues, Pointers.MIDIControl | Pointers>

const matches = (settings: Pick<MIDIMapping, "filterDeviceId" | "channel" | "controlId">,
                 deviceId: string, channel: int, controlId: int): boolean =>
    settings.controlId === controlId
    && (settings.channel === AnyChannel || settings.channel === channel)
    && (settings.filterDeviceId === "" || settings.filterDeviceId === deviceId)

export class MIDILearning implements Terminable {
    readonly #terminator = new Terminator()

    readonly #project: Project
    readonly #connections: SortedSet<Address, ProjectConnection>
    readonly #changes: Notifier<void>
    readonly #globals = new Map<string, GlobalConnection>() // by the address of the setting
    // the track chosen for a global mapping, kept until the tracks change
    readonly #globalTracks = new Map<string, {tracks: string, unit: AudioUnitBoxAdapter}>()

    readonly mapMode: DefaultObservableValue<boolean>
    readonly mapTarget: MutableObservableOption<MIDIMappableField>

    #optMIDIContollers: Option<Field<Pointers.MIDIControllers>> = Option.None
    #optFieldSubscription: Option<Subscription> = Option.None
    #globalsOutdated = false
    #terminated = false

    constructor(project: Project) {
        this.#project = project
        this.#connections = Address.newSet<ProjectConnection>(connection => connection.box.address)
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
        // what can change which global mappings are in effect
        this.#terminator.own(GlobalMIDIMappings.subscribe(() => this.#invalidateGlobals()))
        let structureChanged = false
        this.#terminator.own(project.boxGraph.subscribeToAllUpdates({
            onUpdate: update => {
                if (update.type !== "primitive" || typeof update.newValue === "string"
                    || Number.isInteger(update.newValue)) {structureChanged = true}
            }
        }))
        this.#terminator.own(project.boxGraph.subscribeTransaction({
            onBeginTransaction: () => {},
            onEndTransaction: () => {
                if (structureChanged) {this.#invalidateGlobals()}
                structureChanged = false
            }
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
                const address = box.parameter.targetAddress.unwrap("No parameter address")
                // the project's mapping takes the setting over from a global one
                this.#disconnectGlobal(address.toString())
                const adapter = this.#project.parameterFieldAdapters.get(address)
                this.#connections.add({box, ...this.#connect(adapter, () => MIDIMapping.read(box))})
                this.#invalidateGlobals()
                this.#changes.notify()
            },
            onRemoved: ({box: {address}}) => {
                this.#connections.removeByKey(address).subscription.terminate()
                this.#invalidateGlobals()
                this.#changes.notify()
            }
        }))
        this.#invalidateGlobals()
    }

    get numberOfConnections(): int {return this.#connections.size()}

    controllerBoxes(): ReadonlyArray<MIDIControllerBox> {return this.#connections.values().map(({box}) => box)}

    subscribeChanges(observer: Observer<void>): Subscription {return this.#changes.subscribe(observer)}

    receive(data: Uint8Array, deviceId: string): void {
        if (!MidiData.isController(data)) {return}
        const channel = MidiData.readChannel(data)
        const controlId = MidiData.readParam1(data)
        const value = MidiData.readParam2(data)
        this.#syncGlobals()
        if (this.mapMode.getValue()) {
            this.mapTarget.ifSome(field => {
                const bound = this.#findByAddress(field.address)
                    .mapOr(({mapping}) => matches(mapping(), deviceId, channel, controlId), false)
                if (!bound) {this.#bind(field, deviceId, channel, controlId)}
                this.mapTarget.clear()
            })
            this.#syncGlobals()
        }
        this.#all()
            .filter(({mapping}) => matches(mapping(), deviceId, channel, controlId))
            .forEach(({deliver}) => deliver(value))
    }

    /** All mappings in effect in this project */
    mappings(): ReadonlyArray<{adapter: AutomatableParameterFieldAdapter, mapping: MIDIMapping}> {
        this.#syncGlobalsIfOutdated()
        return this.#all().map(({adapter, mapping}) => ({adapter, mapping: mapping()}))
    }

    /** The global ones among them */
    globalMappings(): ReadonlyArray<Pick<GlobalConnection, "entry" | "adapter" | "match">> {
        this.#syncGlobalsIfOutdated()
        return [...this.#globals.values()]
    }

    /** Moves a global mapping into this project, so no other project uses it anymore */
    keepInProjectOnly(entry: GlobalMIDIMappings.Entry, field: MIDIMappableField): void {
        this.createMapping(field, box => MIDIMapping.write(box, entry))
        GlobalMIDIMappings.remove(entry.slot)
    }

    hasMidiConnection(address: Address): boolean {
        this.#syncGlobalsIfOutdated()
        return this.#findByAddress(address).nonEmpty()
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

    /** Whether the global mapping drives a setting of this project right now */
    isInUse(entry: GlobalMIDIMappings.Entry): boolean {
        const id = GlobalMIDIMappings.idOf(entry.slot)
        return this.globalMappings().some(other => GlobalMIDIMappings.idOf(other.entry.slot) === id)
    }

    switchOff(entry: GlobalMIDIMappings.Entry): void {
        this.#resolveGlobal(entry.slot)
            .ifSome(({adapter}) => GlobalMIDIMappings.setOff(this.#project, adapter.address, true))
    }

    /** Whether switching the global mapping on would put it to use, false while the project's own mapping wins */
    canSwitchOn(entry: GlobalMIDIMappings.Entry): boolean {
        return this.#resolveGlobal(entry.slot).mapOr(({adapter}) =>
            GlobalMIDIMappings.isOff(this.#project, adapter.address)
            && this.#findConnectionByParameterAddress(adapter.address).isEmpty(), false)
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
        this.#terminated = true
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
        // mapping a setting again keeps how it is mapped, also when that came from a global mapping
        const previous = this.#findByAddress(field.address).map(({mapping}) => mapping())
        this.createMapping(field, box => {
            previous.ifSome(mapping => MIDIMapping.write(box, mapping))
            box.deviceId.setValue(deviceId)
            if (box.filterDeviceId.getValue() !== "") {box.filterDeviceId.setValue(deviceId)}
            box.deviceChannel.setValue(channel)
            box.controlId.setValue(controlId)
        })
    }

    #connect(adapter: AutomatableParameterFieldAdapter, mapping: Provider<MIDIMapping>): MIDIConnection {
        const registration = adapter.registerMidiControl()
        const {deliver, cancel} = this.#createDelivery(adapter, mapping)
        return {
            adapter, mapping, deliver,
            subscription: {
                terminate: () => {
                    cancel()
                    registration.terminate()
                }
            }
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

    #invalidateGlobals(): void {
        if (this.#globalsOutdated) {return}
        this.#globalsOutdated = true
        // not right away, this is called while boxes are still being changed
        queueMicrotask(() => this.#syncGlobalsIfOutdated())
    }

    #syncGlobalsIfOutdated(): void {
        if (this.#globalsOutdated) {this.#syncGlobals()}
    }

    /**
     * Connects the global mappings in effect in this project: their track and setting exist,
     * and the project maps neither the setting nor the controller itself.
     */
    #syncGlobals(): void {
        this.#globalsOutdated = false
        if (this.#terminated) {return}
        const ranks: Record<GlobalMIDIMappings.Match, int> = {name: 0, wave: 1, position: 2}
        const own = this.#connections.values()
        const wanted = new Map<string, Pick<GlobalConnection, "entry" | "adapter" | "match">>()
        if (this.#optMIDIContollers.nonEmpty()) {
            GlobalMIDIMappings.list()
                .flatMap(entry => this.#resolveGlobal(entry.slot)
                    .mapOr(({adapter, match}) => [{entry, adapter, match}], []))
                .sort((a, b) => ranks[a.match] - ranks[b.match])
                .forEach(found => {
                    const {entry: {filterDeviceId, channel, controlId}, adapter: {address}} = found
                    // a setting has one mapping, of several global ones the best matching one
                    if (wanted.has(address.toString())
                        || this.#findConnectionByParameterAddress(address).nonEmpty()
                        || GlobalMIDIMappings.isOff(this.#project, address)
                        || own.some(({mapping}) =>
                            matches(mapping(), filterDeviceId, channel, controlId))) {return}
                    wanted.set(address.toString(), found)
                })
        }
        let changed = false
        this.#globals.forEach((connection, key) => {
            const next = wanted.get(key)
            if (isDefined(next) && next.adapter === connection.adapter
                && JSON.stringify(next.entry) === JSON.stringify(connection.entry)) {
                wanted.delete(key)
                return
            }
            this.#disconnectGlobal(key)
            changed = true
        })
        wanted.forEach(({entry, adapter, match}, key) => {
            this.#globals.set(key, {entry, match, ...this.#connect(adapter, () => entry)})
            changed = true
        })
        if (changed) {this.#changes.notify()}
    }

    #disconnectGlobal(key: string): void {
        this.#globals.get(key)?.subscription.terminate()
        this.#globals.delete(key)
    }

    #resolveGlobal(slot: GlobalMIDIMappings.Slot): Option<GlobalMIDIMappings.Resolved> {
        const tracks = GlobalMIDIMappings.unitsOfType(this.#project, slot.unit)
            .map(unit => `${unit.address.toString()} ${unit.label}`).join("|")
        const id = GlobalMIDIMappings.trackIdOf(slot)
        const chosen = this.#globalTracks.get(id)
        const resolved = GlobalMIDIMappings.resolve(this.#project, slot,
            chosen?.tracks === tracks ? chosen.unit : undefined)
        resolved.ifSome(({unit}) => {
            if (isDefined(unit)) {this.#globalTracks.set(id, {tracks, unit})}
        })
        return resolved
    }

    #killAllConnections(): void {
        this.#connections.forEach(({subscription}) => subscription.terminate())
        this.#connections.clear()
        Array.from(this.#globals.keys()).forEach(key => this.#disconnectGlobal(key))
    }

    #all(): ReadonlyArray<MIDIConnection> {return [...this.#connections.values(), ...this.#globals.values()]}

    #findByAddress(address: Address): Option<MIDIConnection> {
        return Option.wrap(this.#all().find(({adapter}) => adapter.address.equals(address)))
    }

    // only the project's own, these have a box
    #findConnectionByParameterAddress(address: Address): Option<ProjectConnection> {
        return Option.wrap(this.#connections.values().find(({box}) =>
            box.parameter.targetAddress.mapOr(target => target.equals(address), false)))
    }
}