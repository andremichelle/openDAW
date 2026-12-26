import {NoteEvent, ppqn} from "@opendaw/lib-dsp"
import {
    Arrays,
    bipolar,
    float,
    int,
    isDefined,
    Option,
    Selectable,
    Terminator,
    unitValue,
    UUID
} from "@opendaw/lib-std"
import {NoteEventBox, NoteEventGroupBox} from "@opendaw/studio-boxes"
import {Address, Field, Propagation, Update} from "@opendaw/lib-box"
import {Pointers} from "@opendaw/studio-enums"
import {BoxAdapter} from "../../BoxAdapter"
import {BoxAdaptersContext} from "../../BoxAdaptersContext"
import {NoteEventCollectionBoxAdapter} from "../collection/NoteEventCollectionBoxAdapter"
import {NoteEventFeatures} from "./NoteEventFeatures"

type CopyToParams = {
    position?: ppqn,
    duration?: ppqn,
    pitch?: int,
    playCount?: int,
    playCurve?: bipolar,
    velocity?: unitValue,
    split?: boolean,
    groups?: NoteEventFeatures.GroupMapping,
    events?: Field<Pointers.NoteEvents>
}

export class NoteEventBoxAdapter implements NoteEvent, BoxAdapter, Selectable {
    readonly type = "note-event"

    readonly #context: BoxAdaptersContext
    readonly #box: NoteEventBox
    readonly #terminator: Terminator
    readonly #featureWatch: Terminator

    #isSelected: boolean = false

    constructor(context: BoxAdaptersContext, box: NoteEventBox) {
        this.#context = context
        this.#box = box
        this.#terminator = new Terminator()
        this.#featureWatch = this.#terminator.own(new Terminator())
        const watcher = {onAdded: () => this.#watchFeatures(true), onRemoved: () => this.#watchFeatures(true)}
        this.#terminator.ownAll(
            this.#box.random.pointerHub.subscribe(watcher),
            this.#box.split.pointerHub.subscribe(watcher))
        this.#watchFeatures(false)
        this.#terminator.own(this.#box.group.subscribe(() => this.#watchFeatures(true)))
        this.#terminator.own(this.#box.subscribe(Propagation.Children, (update: Update) => {
            if (this.collection.isEmpty()) {return}
            if (update.type === "primitive" || update.type === "pointer") {
                const collection = this.collection.unwrap()
                const updatedFieldKeys = update.address.fieldKeys
                const pitchChanged = Arrays.equals(this.#box.pitch.address.fieldKeys, updatedFieldKeys)
                const positionChanged = Arrays.equals(this.#box.position.address.fieldKeys, updatedFieldKeys)
                if (pitchChanged || positionChanged) {
                    collection.requestSorting()
                } else {
                    collection.onEventPropertyChanged()
                }
            }
        }))
    }

    onSelected(): void {
        this.#isSelected = true
        this.collection.ifSome(region => region.onEventPropertyChanged())
    }
    onDeselected(): void {
        this.#isSelected = false
        this.collection.ifSome(region => region.onEventPropertyChanged())
    }

    terminate(): void {this.#terminator.terminate()}

    #watchFeatures(notify: boolean): void {
        this.#featureWatch.terminate()
        const changed = () => this.collection.ifSome(collection => collection.onEventPropertyChanged())
        NoteEventFeatures.chanceBox(this.#box).ifSome(chance => this.#featureWatch.own(
            chance.subscribe(Propagation.Children, changed)))
        NoteEventFeatures.groupBox(this.#box).ifSome(group => this.#featureWatch.own(
            group.subscribe(Propagation.Children, changed)))
        NoteEventFeatures.repeatBox(this.#box).ifSome(repeat => this.#featureWatch.own(
            repeat.subscribe(Propagation.Children, changed)))
        if (notify) {changed()}
    }

    get box(): NoteEventBox {return this.#box}
    get uuid(): UUID.Bytes {return this.#box.address.uuid}
    get address(): Address {return this.#box.address}
    get position(): ppqn {return this.#box.position.getValue()}
    get duration(): ppqn {return this.#box.duration.getValue()}
    get complete(): int {return this.position + this.duration}
    get velocity(): float {return this.#box.velocity.getValue()} // 0.0...1.0
    get pitch(): int {return this.#box.pitch.getValue()} // 0...127
    get cent(): number {return this.#box.cent.getValue()} // -50.0...+50.0
    get chance(): int {return NoteEventFeatures.readChance(this.#box)}
    get group(): Option<NoteEventGroupBox> {return NoteEventFeatures.groupBox(this.#box)}
    get playCount(): int {return NoteEventFeatures.readPlayCount(this.#box)}
    get playCurve(): bipolar {return NoteEventFeatures.readPlayCurve(this.#box)}
    get repeatLength(): unitValue {return NoteEventFeatures.readRepeatLength(this.#box)}
    get velocityFade(): bipolar {return NoteEventFeatures.readVelocityFade(this.#box)}
    get isSelected(): boolean {return this.#isSelected}
    get collection(): Option<NoteEventCollectionBoxAdapter> {
        return this.#box.events.targetVertex
            .map(vertex => this.#context.boxAdapters.adapterFor(vertex.box, NoteEventCollectionBoxAdapter))
    }
    normalizedPitch(): unitValue {
        if (this.collection.isEmpty()) {return 0.5}
        const {minPitch, maxPitch} = this.collection.unwrap()
        return minPitch === maxPitch ? 0.5 : 1.0 - (this.pitch - minPitch) / (maxPitch - minPitch)
    }

    copyAsNoteEvent(): NoteEvent {
        return {
            type: "note-event",
            position: this.position,
            duration: this.duration,
            pitch: this.pitch,
            cent: this.cent,
            velocity: this.velocity
        }
    }

    copyTo(options?: CopyToParams): NoteEventBoxAdapter {
        const copy = NoteEventBox.create(this.#context.boxGraph, UUID.generate(), box => {
            box.position.setValue(options?.position ?? this.position)
            box.duration.setValue(options?.duration ?? this.duration)
            box.pitch.setValue(options?.pitch ?? this.pitch)
            box.events.refer(options?.events ?? this.collection.unwrap("collection").box.events)
            box.velocity.setValue(options?.velocity ?? this.velocity)
            box.cent.setValue(this.cent)
        })
        NoteEventFeatures.copy(this.#box, copy, {
            split: options?.split ?? true,
            groups: options?.groups ?? NoteEventFeatures.createGroupMapping()
        })
        if (isDefined(options?.playCount)) {NoteEventFeatures.writePlayCount(copy, options.playCount)}
        if (isDefined(options?.playCurve)) {NoteEventFeatures.writePlayCurve(copy, options.playCurve)}
        return this.#context.boxAdapters.adapterFor(copy, NoteEventBoxAdapter)
    }

    computeCurveValue(ratio: unitValue): unitValue {return NoteEvent.curveFunc(ratio, this.playCurve)}
    parts(): ReadonlyArray<NoteEvent> {
        const {position, duration, pitch, cent, velocity, playCount, repeatLength, velocityFade} = this
        if (playCount <= 1) {return [this.copyAsNoteEvent()]}
        return Arrays.create((index) => {
            const a = Math.floor(this.computeCurveValue(index / playCount) * duration)
            const b = Math.floor(this.computeCurveValue((index + 1) / playCount) * duration)
            return {
                type: "note-event", position: Math.floor(position + a),
                duration: Math.max(1, Math.floor((b - a) * repeatLength)), pitch, cent,
                velocity: velocity * NoteEventFeatures.velocityGain(velocityFade, index, playCount)
            }
        }, playCount)
    }
    canConsolidate(): boolean {return this.playCount > 1}
    consolidate(): ReadonlyArray<NoteEventBoxAdapter> {return this.#replaceWith(this.parts())}
    // two halves cannot compete as one note in a Play One group
    canCut(position: ppqn): boolean {
        const competes = this.group.mapOr(({mode, pointerHub}) =>
            mode.getValue() === NoteEventFeatures.GroupMode.PlayOne && pointerHub.incoming().length > 1, false)
        return !competes && this.position < position && position < this.complete
    }
    cut(position: ppqn): ReadonlyArray<NoteEventBoxAdapter> {
        if (!this.canCut(position)) {return Arrays.empty()}
        return this.#replaceWith(this.parts().flatMap(part => {
            const complete = part.position + part.duration
            return part.position < position && position < complete
                ? [{...part, duration: position - part.position}, {...part, position, duration: complete - position}]
                : [part]
        }))
    }

    #replaceWith(parts: ReadonlyArray<NoteEvent>): ReadonlyArray<NoteEventBoxAdapter> {
        const {chance, group: sourceGroup} = this
        const playOne = sourceGroup.mapOr(group => group.mode.getValue() === NoteEventFeatures.GroupMode.PlayOne, false)
        const groups = NoteEventFeatures.createGroupMapping()
        sourceGroup.ifSome(group => {
            if (!playOne || group.pointerHub.incoming().length === 1) {
                groups.add({source: group.address.uuid, target: group})
            }
        })
        const events = this.collection.unwrap("collection").box.events
        const adapters = parts.map(({position, duration, velocity}) =>
            this.copyTo({position, duration, velocity, split: false, groups, events}))
        this.#box.delete()
        if (playOne) {
            adapters[0].group.ifSome(group => group.mode.setValue(NoteEventFeatures.GroupMode.PlayAll))
        } else if (sourceGroup.isEmpty() && chance < 100) {
            NoteEventFeatures.group(adapters.map(adapter => adapter.box), NoteEventFeatures.GroupMode.PlayAll)
        }
        return adapters
    }
}