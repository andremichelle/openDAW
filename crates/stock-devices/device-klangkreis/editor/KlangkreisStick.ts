import {clampUnit, unitValue} from "@opendaw/lib-std"

/** how fast a finger circles around a centre, 0 at rest to 1 at a full stroke */
export class KlangkreisStick {
    static readonly #FullTurnsPerSecond = 0.9
    static readonly #SmoothSeconds = 0.15

    #angle: number
    #turned: number = 0
    #speed: number = 0

    constructor(x: number, y: number) {this.#angle = Math.atan2(y, x)}

    /** where the finger is, seen from the centre */
    get angle(): number {return this.#angle}

    move(x: number, y: number): void {
        const angle = Math.atan2(y, x)
        const difference = angle - this.#angle
        // the short way around
        this.#turned += Math.abs(Math.atan2(Math.sin(difference), Math.cos(difference)))
        this.#angle = angle
    }

    /** the speed after another `seconds` */
    advance(seconds: number): unitValue {
        if (seconds > 0) {
            const turns = this.#turned / (2 * Math.PI) / seconds
            this.#speed += (clampUnit(turns / KlangkreisStick.#FullTurnsPerSecond) - this.#speed) * (1 - Math.exp(-seconds / KlangkreisStick.#SmoothSeconds))
            this.#turned = 0
        }
        return this.#speed < 0.03 ? 0 : this.#speed
    }
}
