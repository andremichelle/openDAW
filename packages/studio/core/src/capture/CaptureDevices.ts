import {asInstanceOf, byte, isDefined, Maybe, Notifier, Option, SortedSet, Subscription, Terminable, unitValue, UUID} from "@opendaw/lib-std"
import {AudioUnitBox, BoxVisitor, CaptureAudioBox, CaptureMidiBox} from "@opendaw/studio-boxes"
import {NoteLifeCycle} from "@opendaw/studio-adapters"
import {Project} from "../project"
import {Capture} from "./Capture"
import {CaptureMidi} from "./CaptureMidi"
import {CaptureAudio} from "./CaptureAudio"

type CaptureSubscription = { uuid: UUID.Bytes, subscription: Subscription }

export class CaptureDevices implements Terminable {
    readonly #project: Project
    readonly #subscription: Subscription
    readonly #captures: SortedSet<UUID.Bytes, Capture>
    readonly #captureSubscriptions: SortedSet<UUID.Bytes, CaptureSubscription>
    readonly #changeNotifier = new Notifier<void>

    constructor(project: Project) {
        this.#project = project
        this.#captures = UUID.newSet<Capture>(({uuid}) => uuid)
        this.#captureSubscriptions = UUID.newSet<CaptureSubscription>(({uuid}) => uuid)
        this.#subscription = this.#project.rootBox.audioUnits.pointerHub.catchupAndSubscribe({
            onAdded: ({box}) => {
                const uuid = box.address.uuid
                const audioUnitBox = asInstanceOf(box, AudioUnitBox)
                const subscription = audioUnitBox.capture.catchupAndSubscribe(pointer => {
                    this.#captures.removeByKeyIfExist(uuid)?.terminate()
                    pointer.targetVertex.ifSome(({box}) => {
                        const capture: Maybe<Capture> = box.accept<BoxVisitor<Capture>>({
                            visitCaptureMidiBox: (box: CaptureMidiBox) => new CaptureMidi(this, audioUnitBox, box),
                            visitCaptureAudioBox: (box: CaptureAudioBox) => new CaptureAudio(this, audioUnitBox, box)
                        })
                        if (isDefined(capture)) {
                            this.#captures.add(capture)
                            this.#changeNotifier.notify()
                        }
                    })
                })
                this.#captureSubscriptions.add({uuid, subscription})
            },
            onRemoved: ({box: {address: {uuid}}}) => {
                this.#captures.removeByKeyIfExist(uuid)?.terminate()
                this.#captureSubscriptions.removeByKeyIfExist(uuid)?.subscription.terminate()
                this.#changeNotifier.notify()
            }
        })
    }

    get project(): Project {return this.#project}

    get(uuid: UUID.Bytes): Option<Capture> {return this.#captures.opt(uuid)}
    audio(uuid: UUID.Bytes): Option<CaptureAudio> {
        return this.get(uuid).flatMap(capture => capture instanceof CaptureAudio ? Option.wrap(capture) : Option.None)
    }

    midi(uuid: UUID.Bytes): Option<CaptureMidi> {
        return this.get(uuid).flatMap(capture => capture instanceof CaptureMidi ? Option.wrap(capture) : Option.None)
    }

    // A key held on a device itself. It arms the track, so what is played there gets recorded like any keyboard.
    playKey(uuid: UUID.Bytes, pitch: byte, velocity: unitValue): Terminable {
        return this.midi(uuid).match({
            none: () => NoteLifeCycle.start(signal => this.#project.engine.noteSignal(signal), uuid, pitch, velocity),
            some: capture => {
                if (!capture.armed.getValue() && !this.#project.isRecording()) {
                    this.#captures.values()
                        .filter(other => other !== capture && other instanceof CaptureMidi)
                        .forEach(other => other.armed.setValue(false))
                    this.setArm(capture, false)
                }
                return NoteLifeCycle.start(signal => capture.notify(signal), uuid, pitch, velocity)
            }
        })
    }

    setArm(subject: Capture, exclusive: boolean): void {
        if (this.#project.audioUnitFreeze.isFrozenUuid(subject.audioUnitBox.address.uuid)) {return}
        const arming = !subject.armed.getValue()
        subject.armed.setValue(arming)
        if (arming && exclusive) {
            this.#captures.values()
                .filter(capture => subject !== capture)
                .forEach(capture => capture.armed.setValue(false))
        }
    }

    allCaptures(): ReadonlyArray<Capture> {return this.#captures.values()}
    subscribeChanges(observer: () => void): Subscription {return this.#changeNotifier.subscribe(observer)}

    filterArmed(): ReadonlyArray<Capture> {
        return this.#captures.values()
            .filter(capture => capture.armed.getValue()
                && capture.audioUnitBox.input.pointerHub.nonEmpty()
                && !this.#project.audioUnitFreeze.isFrozenUuid(capture.audioUnitBox.address.uuid))
    }

    terminate(): void {
        this.#subscription.terminate()
        this.#captures.forEach(capture => capture.terminate())
        this.#captures.clear()
    }
}