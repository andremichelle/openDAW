import {
    Arrays, BinarySearch, clamp, int, Notifier, NumberComparator, Observer, Subscription, Terminable, Terminator, ValueAxis
} from "@opendaw/lib-std"
import {ScrollModel} from "@/ui/components/ScrollModel.ts"

const AllPitches: ReadonlyArray<int> = Array.from({length: 128}, (_, pitch) => pitch)

export class PitchPositioner implements Terminable {
    static readonly MinNoteHeight = 8
    static readonly MaxNoteHeight = 32

    readonly #terminator: Terminator = new Terminator()
    readonly #notifier: Notifier<PitchPositioner>
    readonly #scrollModel: ScrollModel
    readonly #valueAxis: ValueAxis

    // the pitch of each row, from the bottom
    #rows: ReadonlyArray<int> = AllPitches
    #noteHeight: int = 16

    constructor() {
        this.#notifier = new Notifier<PitchPositioner>()
        this.#scrollModel = this.#terminator.own(new ScrollModel())
        this.#scrollModel.contentSize = this.totalHeight
        this.#terminator.own(this.#scrollModel.subscribe(() => this.#notifier.notify(this)))
        this.#valueAxis = {
            axisToValue: (y: number) => {
                const position = clamp(this.#yToPosition(y), 0, this.#rows.length)
                const row = Math.min(Math.floor(position), this.#rows.length - 1)
                return this.#rows[row] + position - row - 1.0
            },
            valueToAxis: (x: number) => this.pitchToY(x)
        }
    }

    moveBy(pixels: number): void {this.position = this.#scrollModel.position + pixels}

    set centerNote(note: int) {
        if (this.height === 0) {
            console.warn("Cannot set 'centerNote'. Height is zero.")
            return
        }
        this.#scrollModel.position = (this.totalHeight - (this.#rowOf(note) + 0.5) * this.#noteHeight) - this.height * 0.5
    }
    get centerNote(): int {return this.yToPitch(this.height * 0.5)}

    /** Folds the view to these pitches in ascending order, all when there are none. */
    set rows(value: ReadonlyArray<int>) {
        const rows = value.length === 0 ? AllPitches : value
        if (Arrays.equals(this.#rows, rows)) {return}
        const anchor = this.centerNote
        this.#rows = rows
        this.#scrollModel.contentSize = this.totalHeight
        if (this.height > 0) {this.centerNote = anchor}
        this.#notifier.notify(this)
    }
    get rows(): ReadonlyArray<int> {return this.#rows}
    get isFolded(): boolean {return this.#rows !== AllPitches}
    /** the rows in sight */
    get visibleRows(): ReadonlyArray<int> {
        const first = Math.max(0, Math.floor(this.#yToPosition(this.height)))
        return this.#rows.slice(first, Math.floor(this.#yToPosition(0)) + 1)
    }

    pitchToY(note: int): number {return this.totalHeight - (this.#rowOf(note) + 1) * this.#noteHeight - Math.round(this.#scrollModel.position)}
    yToPitch(y: number): int {return this.#rows[clamp(Math.floor(this.#yToPosition(y)), 0, this.#rows.length - 1)]}
    /** 0 at the lowest row, 1 above the highest one */
    pitchToUnit(note: int): number {return this.#rowOf(note) / this.#rows.length}
    subscribe(observer: Observer<PitchPositioner>): Subscription {return this.#notifier.subscribe(observer)}
    terminate(): void {this.#terminator.terminate()}

    get scrollModel(): ScrollModel {return this.#scrollModel}
    get valueAxis(): ValueAxis {return this.#valueAxis}
    set height(value: number) {this.#scrollModel.trackSize = this.#scrollModel.visibleSize = value}
    get height(): number {return this.#scrollModel.visibleSize}
    set position(value: number) {
        this.#scrollModel.position = value
        this.#notifier.notify(this)
    }
    get position(): number {return this.#scrollModel.position}
    set noteHeight(value: int) {
        value = clamp(Math.floor(value), PitchPositioner.MinNoteHeight, PitchPositioner.MaxNoteHeight)
        if (this.#noteHeight === value) {return}
        const anchor = this.centerNote
        this.#noteHeight = value
        this.#scrollModel.contentSize = this.totalHeight
        if (this.centerNote === anchor || this.height === 0) {
            this.#notifier.notify(this)
        } else {
            this.centerNote = anchor
        }
    }
    get noteHeight(): int {return this.#noteHeight}
    get totalHeight(): int {return this.#noteHeight * this.#rows.length}

    #yToPosition(y: number): number {return (this.totalHeight - y - Math.round(this.#scrollModel.position)) / this.#noteHeight}
    // a pitch without a row of its own shares the one below
    #rowOf(note: number): number {
        if (!this.isFolded) {return note}
        const pitch = Math.ceil(note)
        return Math.max(0, BinarySearch.rightMost(this.#rows, pitch, NumberComparator)) - (pitch - note)
    }
}
