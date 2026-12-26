import {Arrays, asDefined, EmptyExec, panic, SortedSet, Subscription, Terminable, Terminator, UUID} from "@opendaw/lib-std"
import {Pointers} from "@opendaw/studio-enums"
import {AudioBusBox, AudioSinkDeviceBox, AudioUnitBox, AuxSendBox, BoxVisitor} from "@opendaw/studio-boxes"
import {AudioSinkDeviceBoxAdapter, AudioUnitBoxAdapter, BoxAdapters, IndexedBoxAdapterCollection} from "@opendaw/studio-adapters"
import {DeferExec, deferNextFrame} from "@opendaw/lib-dom"
import {Box} from "@opendaw/lib-box"

export interface ChannelStripView {
    silent(value: boolean): void
}

interface ChannelStripState {
    adapter: AudioUnitBoxAdapter
    views: Array<ChannelStripView>
    subscription: Subscription
}

export class Mixer implements Terminable {
    readonly #terminator: Terminator = new Terminator()
    readonly #audioUnits: IndexedBoxAdapterCollection<AudioUnitBoxAdapter, Pointers.AudioUnits>
    readonly #boxAdapters: BoxAdapters
    readonly #states: SortedSet<UUID.Bytes, ChannelStripState>
    readonly #solo: Set<AudioUnitBoxAdapter>
    readonly #virtualSolo: Set<AudioUnitBoxAdapter>
    readonly #deferUpdate: DeferExec

    constructor(audioUnits: IndexedBoxAdapterCollection<AudioUnitBoxAdapter, Pointers.AudioUnits>,
                boxAdapters: BoxAdapters) {
        this.#audioUnits = audioUnits
        this.#boxAdapters = boxAdapters
        this.#states = UUID.newSet(({adapter: {uuid}}) => uuid)
        this.#solo = new Set()
        this.#virtualSolo = new Set()
        this.#deferUpdate = this.#terminator.own(deferNextFrame(() => this.#updateStates()))
        this.#terminator.own(audioUnits.catchupAndSubscribe({
            onAdd: (adapter: AudioUnitBoxAdapter) => {
                const {mute, solo} = adapter.namedParameter
                const views: Array<ChannelStripView> = []
                this.#states.add({
                    adapter,
                    views,
                    subscription: Terminable.many(
                        mute.catchupAndSubscribe(owner => {
                            if (owner.getControlledValue()) {
                                views.forEach(view => view.silent(true))
                            } else {
                                this.#deferUpdate.request()
                            }
                        }),
                        solo.catchupAndSubscribe(owner => {
                            if (owner.getControlledValue() && !adapter.isOutput) {
                                this.#solo.add(adapter)
                            } else {
                                this.#solo.delete(adapter)
                            }
                            this.#deferUpdate.request()
                        }))
                })
            },
            onRemove: (adapter: AudioUnitBoxAdapter) => {
                if (adapter.isOutput) {
                    console.warn(`[Mixer] OUTPUT unit ${UUID.toString(adapter.uuid)} removed from rootBox.audioUnits`,
                        new Error().stack)
                }
                this.#solo.delete(adapter)
                this.#states.removeByKey(adapter.uuid).subscription.terminate()
                this.#deferUpdate.request()
            },
            onReorder: EmptyExec
        }))
    }

    registerChannelStrip(adapter: AudioUnitBoxAdapter, view: ChannelStripView): Terminable {
        const {uuid} = adapter
        // Diagnostic for the recurring "Unknown key" panic (#924/925/926/984/985): a ChannelStrip was
        // requested for a unit that core Mixer never registered in #states. Capture which unit + state
        // (the bare SortedSet.get only reported "Unknown key: <bytes>"). Strips come from two sites:
        // the mixer panel (rootBox.audioUnits catchup) and DevicePanel (deviceHost.audioUnitBoxAdapter()).
        const optState = this.#states.opt(uuid)
        if (optState.isEmpty()) {
            const inCollection = this.#audioUnits.getAdapterById(uuid).nonEmpty()
            const collectionEdge = adapter.box.collection.targetVertex.mapOr(vertex => vertex.address.toString(), "EMPTY")
            return panic(`Mixer has no channel-strip state for audio-unit ${UUID.toString(uuid)} `
                + `(type=${adapter.type}, attached=${adapter.box.isAttached()}, states=${this.#states.size()}, `
                + `inCollection=${inCollection}, collectionEdge=${collectionEdge}); `
                + `requested for a unit absent from rootBox.audioUnits`)
        }
        const {views} = optState.unwrap("mixer-state")
        views.push(view)
        this.#deferUpdate.request()
        return Terminable.create(() => {
            Arrays.remove(views, view)
            this.#deferUpdate.request()
        })
    }

    // muted, or left out by a solo elsewhere
    isSilent(adapter: AudioUnitBoxAdapter): boolean {
        const {mute, solo} = adapter.namedParameter
        return mute.getControlledValue()
            || this.#solo.size > 0 && !solo.getControlledValue() && !this.#virtualSolo.has(adapter) && !adapter.isOutput
    }

    terminate(): void {this.#terminator.terminate()}

    #updateStates(): void {
        this.#virtualSolo.clear()
        this.#processChannelStrips()
        this.#updateChannelStripViews()
    }

    #processChannelStrips(): void {
        const members = new Set<AudioUnitBoxAdapter>()
        const collectMembers = (adapter: AudioUnitBoxAdapter) => adapter.input.adapter().ifSome(input => {
            if (input.type !== "bus") {return}
            input.box.input.pointerHub.filter(Pointers.AudioOutput)
                .map(pointer => pointer.box)
                .filter((box): box is AudioUnitBox => box instanceof AudioUnitBox)
                .map(box => this.#resolveAdapter(box))
                .forEach(member => {
                    if (member.namedParameter.solo.getControlledValue() || members.has(member)) {return}
                    members.add(member)
                    collectMembers(member)
                })
        })
        const touched = new Set<AudioUnitBoxAdapter>()
        const processUpstreamChannels = (adapter: AudioUnitBoxAdapter) => {
            if (touched.has(adapter)) {return}
            touched.add(adapter)
            adapter.input.adapter().ifSome(input => {
                if (input.type === "bus") {
                    input.box.input.pointerHub
                        .filter(Pointers.AudioOutput)
                        .map(pointer => this.#resolveAdapter(pointer.box))
                        .forEach((adapter) => {
                            const {namedParameter: {solo}} = adapter
                            if (!solo.getControlledValue()) {this.#virtualSolo.add(adapter)}
                            processUpstreamChannels(adapter)
                        })
                }
            })
        }
        const visited = new Set<AudioUnitBoxAdapter>()
        const processDownstreamChannels = (adapter: AudioUnitBoxAdapter) => {
            if (visited.has(adapter)) {return}
            visited.add(adapter)
            this.#outputTargets(adapter).forEach(target => {
                if (target.namedParameter.solo.getControlledValue()) {return}
                this.#virtualSolo.add(target)
                processDownstreamChannels(target)
            })
        }
        this.#states.forEach(({adapter}) => {
            const {namedParameter: {solo}} = adapter
            if (solo.getControlledValue() && !adapter.isOutput) {
                processUpstreamChannels(adapter)
                processDownstreamChannels(adapter)
                collectMembers(adapter)
            }
        })
        // the members of a soloed bus play as part of it, so they keep their FX returns (#643)
        members.forEach(member => processDownstreamChannels(member))
    }

    #outputTargets(adapter: AudioUnitBoxAdapter): ReadonlyArray<AudioUnitBoxAdapter> {
        const sinks = adapter.box.audioEffects.pointerHub.incoming().map(pointer => pointer.box)
            .filter((box): box is AudioSinkDeviceBox => box instanceof AudioSinkDeviceBox)
        const sends = adapter.box.auxSends.pointerHub.incoming().map(pointer => pointer.box)
            .filter((box): box is AuxSendBox => box instanceof AuxSendBox)
        return [adapter.box.output, ...sinks.map(sink => sink.targetBus), ...sends.map(send => send.targetBus)].flatMap(pointer => {
            const bus = pointer.targetVertex.unwrapOrNull()?.box
            if (!(bus instanceof AudioBusBox)) {return []}
            const unit = bus.output.targetVertex.unwrapOrNull()?.box
            return unit instanceof AudioUnitBox ? this.#states.opt(unit.address.uuid).mapOr(state => [state.adapter], []) : []
        })
    }

    #resolveAdapter(box: Box): AudioUnitBoxAdapter {
        return asDefined(box.accept<BoxVisitor<AudioUnitBoxAdapter>>({
            visitAudioUnitBox: ({address: {uuid}}: AudioUnitBox) =>
                this.#states.get(uuid, "channel-strip state").adapter,
            visitAuxSendBox: ({audioUnit: {targetVertex}}: AuxSendBox) =>
                this.#states.get(targetVertex.unwrap("auxSend.target").address.uuid, "channel-strip state").adapter,
            visitAudioSinkDeviceBox: (box: AudioSinkDeviceBox) => this.#states.get(this.#boxAdapters
                .adapterFor(box, AudioSinkDeviceBoxAdapter).audioUnitBoxAdapter().uuid, "channel-strip state").adapter
        }), "Could not resolve entry")
    }

    #updateChannelStripViews(): void {
        this.#states.forEach(({adapter, views}) => {
            const silent = this.isSilent(adapter)
            views.forEach(view => view.silent(silent))
        })
    }
}