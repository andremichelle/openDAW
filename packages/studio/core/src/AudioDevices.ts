import {Promises} from "@opendaw/lib-runtime"
import {Arrays, Errors, isAbsent, isDefined, Notifier, Optional, Subscription} from "@opendaw/lib-std"
import {ConstrainDOM} from "@opendaw/lib-dom"

export class AudioDevices {
    static readonly #streamsChanged: Notifier<void> = new Notifier<void>()

    // an input stream opened or closed: live inputs on the device may read late from now on
    static subscribeStreamsChanged(observer: () => void): Subscription {return this.#streamsChanged.subscribe(observer)}
    static notifyStreamsChanged(): void {this.#streamsChanged.notify()}

    static get available(): boolean {return isDefined(navigator.mediaDevices)}

    static async requestPermission() {
        const mediaDevices = this.#mediaDevices()
        const {status, value: stream} =
            await Promises.tryCatch(mediaDevices.getUserMedia({audio: true}))
        if (status === "rejected") {return Errors.warn("Could not request permission.")}
        stream.getTracks().forEach(track => track.stop())
        this.notifyStreamsChanged()
        await this.updateInputList()
    }

    static async requestStream(constraints: MediaTrackConstraints): Promise<MediaStream> {
        const mediaDevices = this.#mediaDevices()
        const {status, value: stream, error} =
            await Promises.tryCatch(mediaDevices.getUserMedia({audio: constraints}))
        if (status === "rejected") {
            return Errors.warn(Errors.isOverconstrained(error) ?
                error.constraint === "deviceId"
                    ? `Could not find device with id: '${ConstrainDOM.resolveString(constraints.deviceId)}'`
                    : error.constraint
                : String(error))
        }
        this.notifyStreamsChanged()
        await this.updateInputList()
        return stream
    }

    static async updateInputList() {
        this.#inputs = Arrays.empty()
        if (isAbsent(navigator.mediaDevices)) {return}
        const {status, value: devices} = await Promises.tryCatch(navigator.mediaDevices.enumerateDevices())
        if (status === "rejected") {
            return Errors.warn("Could not enumerate devices.")
        }
        this.#inputs = devices.filter(device =>
            device.kind === "audioinput" && device.deviceId !== "" && device.groupId !== "")
    }

    static #inputs: ReadonlyArray<MediaDeviceInfo> = Arrays.empty()

    static #mediaDevices(): MediaDevices {
        const mediaDevices: Optional<MediaDevices> = navigator.mediaDevices
        return isDefined(mediaDevices) ? mediaDevices : Errors.warn("This browser offers no audio inputs.")
    }

    static get inputs(): ReadonlyArray<MediaDeviceInfo> {return this.#inputs}

    static get defaultInput(): Optional<MediaDeviceInfo> {
        return this.#inputs.find(device => device.deviceId === "default") ?? this.#inputs.at(0)
    }
}