import {BoxGraph} from "./graph"
import {
    Arrays,
    assert,
    Editing,
    EditingDraft,
    Exec,
    int,
    isDefined,
    Maybe,
    Notifier,
    Observer,
    Option,
    Predicate,
    Predicates,
    RuntimeNotifier,
    Subscription,
    SyncProvider,
    tryCatch,
    UUID
} from "@opendaw/lib-std"
import {optimizeUpdates, Update} from "./updates"
import {Box} from "./box"

export {optimizeUpdates}

export interface EditingModification {
    readonly updates: ReadonlyArray<Update>
}

class Modification implements EditingModification {
    readonly #updates: ReadonlyArray<Update>

    constructor(updates: ReadonlyArray<Update>) {this.#updates = updates}

    get updates(): ReadonlyArray<Update> {return this.#updates}

    // boxes outside the history that point at a box this step created go with it, else it cannot be unstaged
    inverse(graph: BoxGraph, outsideHistory: Predicate<Box>, resolvedPointers: boolean = false): void {
        graph.beginTransaction()
        const created = UUID.newSet<UUID.Bytes>(uuid => uuid)
        this.#updates.forEach(update => {if (update.type === "new") {created.add(update.uuid)}})
        this.#updates.forEach(update => {
            if (update.type !== "new") {return}
            graph.findBox(update.uuid).ifSome(box => box.incomingEdges()
                .map(pointer => pointer.box)
                .filter(source => source.isAttached() && outsideHistory(source) && !created.hasKey(source.address.uuid))
                .forEach(source => source.delete()))
        })
        this.#updates.toReversed().forEach(update => update.inverse(graph))
        graph.endTransaction(resolvedPointers)
    }

    forward(graph: BoxGraph, resolvedPointers: boolean = false): void {
        graph.beginTransaction()
        this.#updates.forEach(update => update.forward(graph))
        graph.endTransaction(resolvedPointers)
    }
}

export interface ModificationProcess {
    approve(): void
    revert(): void
}

export interface EditingCheckpoint {
    rollback(): void
    commit(): void
    discard(): void
}

export class BoxEditing implements Editing {
    readonly #graph: BoxGraph
    readonly #pending: Array<Modification> = []
    readonly #marked: Array<ReadonlyArray<Modification>> = []
    readonly #openCheckpoints: Array<{ value: boolean }> = [] // the settled flags of open checkpoints, oldest first
    readonly #notifier: Notifier<void>
    readonly #outsideHistory: Predicate<Box>

    #modifying: boolean = false
    #inProcess: boolean = false
    #disabled: boolean = false
    #historyIndex: int = 0
    #savedHistoryIndex: int = 0 // -1 = saved state was spliced away, >= 0 = valid saved position
    #epoch: int = 0

    constructor(graph: BoxGraph,
                outsideHistory: Predicate<Box> = Predicates.alwaysFalse) {
        this.#graph = graph
        this.#outsideHistory = outsideHistory

        this.#notifier = new Notifier<void>()
    }

    get graph(): BoxGraph {return this.#graph}

    // the undo steps that are applied, the last one may still be open
    get history(): ReadonlyArray<ReadonlyArray<EditingModification>> {
        const applied = this.#marked.slice(0, this.#historyIndex)
        return this.#pending.length === 0 ? applied : [...applied, this.#pending.slice()]
    }

    subscribe(observer: Observer<void>): Subscription {
        return this.#notifier.subscribe(observer)
    }

    markSaved(): void {
        if (this.#pending.length > 0) {this.mark()}
        this.#savedHistoryIndex = this.#historyIndex
    }

    hasUnsavedChanges(): boolean {
        if (this.#pending.length > 0) {return true}
        if (this.#savedHistoryIndex === -1) {return true}
        return this.#historyIndex !== this.#savedHistoryIndex
    }

    hasNoChanges(): boolean {return this.#marked.length === 0 && this.#pending.length === 0}

    clear(): void {
        assert(!this.#modifying, "Already modifying")
        Arrays.clear(this.#pending)
        Arrays.clear(this.#marked)
        Arrays.clear(this.#openCheckpoints)
        this.#historyIndex = 0
        this.#savedHistoryIndex = 0
        this.#epoch++
        this.#notifier.notify()
    }

    // everything edited after this call, marked, appended or pending, rolls back or commits as ONE undo step
    checkpoint(): EditingCheckpoint {
        assert(!this.#modifying && !this.#inProcess, "Cannot checkpoint while modifying")
        if (this.#pending.length > 0) {
            if (this.#historyIndex > 0) {
                this.#marked[this.#historyIndex - 1] = [...this.#marked[this.#historyIndex - 1], ...this.#pending.splice(0)]
            } else {
                this.mark()
            }
        }
        const epoch = this.#epoch
        const base = this.#historyIndex
        const baseLength = base > 0 ? this.#marked[base - 1].length : 0
        const settled = {value: false}
        this.#openCheckpoints.push(settled)
        const extract = (): ReadonlyArray<Modification> => {
            const since: Array<Modification> = []
            if (base > 0) {
                since.push(...this.#marked[base - 1].slice(baseLength))
                this.#marked[base - 1] = this.#marked[base - 1].slice(0, baseLength)
            }
            if (this.#historyIndex > base) {
                since.push(...this.#marked.slice(base, this.#historyIndex).flat())
                this.#marked.length = base
                if (this.#savedHistoryIndex > base) {this.#savedHistoryIndex = -1}
            }
            since.push(...this.#pending.splice(0))
            this.#historyIndex = base
            return since
        }
        const settle = (): boolean => {
            if (settled.value || epoch !== this.#epoch) {return false}
            assert(!this.#modifying && !this.#inProcess, "Cannot settle a checkpoint while modifying")
            // a checkpoint taken after this one lies inside it, its edits roll back or commit with this one
            this.#openCheckpoints.splice(this.#openCheckpoints.indexOf(settled)).forEach(entry => entry.value = true)
            return true
        }
        return {
            rollback: () => {
                if (!settle()) {return}
                const result = tryCatch(() => extract().toReversed()
                    .forEach(modification => modification.inverse(this.#graph, this.#outsideHistory)))
                if (result.status === "failure") {
                    if (this.#graph.inTransaction()) {this.#graph.abortTransaction()}
                    this.#notifier.notify()
                    throw result.error
                }
                this.#notifier.notify()
            },
            discard: () => {
                if (!settle()) {return}
                extract()
                this.#notifier.notify()
            },
            commit: () => {
                if (!settle()) {return}
                const since = extract()
                if (since.length > 0) {
                    this.#pending.push(...since)
                    this.mark()
                }
                this.#notifier.notify()
            }
        }
    }

    undo(): boolean {
        if (!this.canUndo()) {return false}
        if (this.#pending.length > 0) {this.mark()}
        console.debug("undo")
        const modifications = this.#marked[--this.#historyIndex]
        const reversed = modifications.toReversed()
        const applied: Array<Modification> = []
        for (const step of reversed) {
            const result = this.#tryStep(() => step.inverse(this.#graph, this.#outsideHistory, true))
            if (result.status === "failure") {
                console.warn(`[BoxEditing] undo step failed and was rolled back`,
                    result.error instanceof Error ? result.error.stack : result.error)
                if (this.#graph.inTransaction()) {this.#graph.abortTransaction()}
                if (result.committed) {applied.push(step)}
                applied.toReversed().forEach(completed => completed.forward(this.#graph))
                this.#marked.splice(this.#historyIndex, 1)
                if (this.#savedHistoryIndex > this.#historyIndex) {
                    this.#savedHistoryIndex--
                } else if (this.#savedHistoryIndex === this.#historyIndex) {
                    this.#savedHistoryIndex = -1
                }
                this.#notifier.notify()
                RuntimeNotifier.notify({message: "History changed by another participant.", icon: "Info"})
                return false
            }
            applied.push(step)
        }
        this.#notifier.notify()
        return true
    }

    redo(): boolean {
        if (!this.canRedo()) {return false}
        console.debug("redo")
        const modifications = this.#marked[this.#historyIndex++]
        const applied: Array<Modification> = []
        for (const step of modifications) {
            const result = this.#tryStep(() => step.forward(this.#graph, true))
            if (result.status === "failure") {
                console.warn(`[BoxEditing] redo step failed and was rolled back`,
                    result.error instanceof Error ? result.error.stack : result.error)
                if (this.#graph.inTransaction()) {this.#graph.abortTransaction()}
                if (result.committed) {applied.push(step)}
                applied.toReversed().forEach(completed => completed.inverse(this.#graph, this.#outsideHistory))
                this.#marked.splice(--this.#historyIndex, 1)
                if (this.#savedHistoryIndex > this.#historyIndex) {this.#savedHistoryIndex = -1}
                this.#notifier.notify()
                RuntimeNotifier.notify({message: "History changed by another participant.", icon: "Info"})
                return false
            }
            applied.push(step)
        }
        this.#notifier.notify()
        return true
    }

    // a step can fail after its transaction committed (a pointer listener threw), then it must be reverted too (1367)
    #tryStep(exec: Exec): { status: "success" } | { status: "failure", error: unknown, committed: boolean } {
        const state = {committed: false}
        const subscription = this.#graph.subscribeTransaction({
            onBeginTransaction: () => {state.committed = false},
            onEndTransaction: (rolledBack: boolean) => {state.committed = !rolledBack}
        })
        const result = tryCatch(exec)
        subscription.terminate()
        return result.status === "success" ? {status: "success"} : {status: "failure", error: result.error, committed: state.committed}
    }

    canUndo(): boolean {
        if (this.#disabled) {return false}
        return this.#historyIndex !== 0 || this.#pending.length > 0
    }

    canRedo(): boolean {
        if (this.#disabled) {return false}
        if (this.#historyIndex === this.#marked.length) {return false}
        return this.#pending.length <= 0
    }

    modify<R>(modifier: SyncProvider<Maybe<R>>, mark: boolean = true): Option<R> {
        assert(!this.#inProcess, "Cannot call modify while a modification process is running")
        if (this.#modifying || this.#graph.inTransaction()) {
            this.#notifier.notify()
            return Option.wrap(modifier())
        }
        // No pre-flush: a marked modify FOLDS any leftover unmarked pending into its own history entry (sealed by
        // the `if (mark) {this.mark()}` below) instead of sealing that pending as a separate step first. The only
        // thing ever left unmarked in `#pending` is UI-state (selection, edit pointers) or a gesture still building
        // its step; both belong WITH the edit they precede, not as their own phantom undo entry. Gestures that must
        // stay a distinct step already self-seal with an explicit `mark()` at their boundaries (knob/slider drags,
        // recording), so they never depend on this. A prior marked action is already sealed by its own `mark()`.
        this.#modifying = true
        const updates: Array<Update> = []
        const subscription = this.#graph.subscribeToAllUpdates({
            onUpdate: (update: Update) => updates.push(update)
        })
        const result = tryCatch(() => {
            this.#graph.beginTransaction()
            const result = modifier()
            this.#graph.endTransaction()
            return result
        })
        subscription.terminate()
        this.#modifying = false
        if (result.status === "failure") {
            if (this.#graph.inTransaction()) {this.#graph.abortTransaction()}
            throw result.error
        }
        const optimized = optimizeUpdates(updates)
        if (optimized.length > 0) {
            this.#pending.push(new Modification(optimized))
        }
        if (mark) {this.mark()}
        this.#notifier.notify()
        return Option.wrap(result.value)
    }

    append<R>(modifier: SyncProvider<Maybe<R>>): Option<R> {
        assert(!this.#inProcess, "Cannot call append while a modification process is running")
        if (this.#modifying || this.#graph.inTransaction()) {
            this.#notifier.notify()
            return Option.wrap(modifier())
        }
        if (this.#pending.length > 0) {
            if (this.#historyIndex > 0) {
                this.#marked[this.#historyIndex - 1] =
                    [...this.#marked[this.#historyIndex - 1], ...this.#pending.splice(0)]
            } else {
                this.mark()
            }
        }
        this.#modifying = true
        const updates: Array<Update> = []
        const subscription = this.#graph.subscribeToAllUpdates({
            onUpdate: (update: Update) => updates.push(update)
        })
        const result = tryCatch(() => {
            this.#graph.beginTransaction()
            const result = modifier()
            this.#graph.endTransaction()
            return result
        })
        subscription.terminate()
        this.#modifying = false
        if (result.status === "failure") {
            if (this.#graph.inTransaction()) {this.#graph.abortTransaction()}
            throw result.error
        }
        const optimized = optimizeUpdates(updates)
        if (optimized.length > 0) {
            const modification = new Modification(optimized)
            if (this.#historyIndex > 0) {
                if (this.#marked.length > this.#historyIndex) {
                    if (this.#savedHistoryIndex > this.#historyIndex) {
                        this.#savedHistoryIndex = -1
                    }
                    this.#marked.splice(this.#historyIndex)
                }
                this.#marked[this.#historyIndex - 1] =
                    [...this.#marked[this.#historyIndex - 1], modification]
            } else {
                this.#marked.push([modification])
                this.#historyIndex = this.#marked.length
            }
        }
        this.#notifier.notify()
        return Option.wrap(result.value)
    }

    beginModification(): ModificationProcess {
        assert(!this.#modifying && !this.#inProcess, "Cannot begin modification while another is in progress")
        this.#modifying = true
        this.#inProcess = true
        const updates: Array<Update> = []
        const subscription = this.#graph.subscribeToAllUpdates({
            onUpdate: (update: Update) => updates.push(update)
        })
        this.#graph.beginTransaction()
        const cleanup = () => {
            subscription.terminate()
            this.#modifying = false
            this.#inProcess = false
        }
        return {
            approve: () => {
                const result = tryCatch(() => this.#graph.endTransaction())
                cleanup()
                if (result.status === "failure") {throw result.error}
                const optimized = optimizeUpdates(updates)
                if (optimized.length > 0) {
                    this.#pending.push(new Modification(optimized))
                }
                this.mark()
                this.#notifier.notify()
            },
            revert: () => {
                const result = tryCatch(() => this.#graph.endTransaction())
                cleanup()
                if (result.status === "success" && updates.length > 0) {
                    new Modification(updates).inverse(this.#graph, this.#outsideHistory)
                }
            }
        }
    }

    mark(): void {
        if (this.#pending.length === 0) {return}
        if (this.#marked.length - this.#historyIndex > 0) {
            if (this.#savedHistoryIndex > this.#historyIndex) {
                this.#savedHistoryIndex = -1
            }
            this.#marked.splice(this.#historyIndex)
        }
        this.#marked.push(this.#pending.splice(0))
        this.#historyIndex = this.#marked.length
    }

    revertPending(): void {
        if (this.#pending.length === 0) {return}
        this.#pending.reverse().forEach(modification => modification.inverse(this.#graph, this.#outsideHistory))
        this.#pending.length = 0
        this.#notifier.notify()
    }

    draft(): EditingDraft {
        const own: Array<Modification> = []
        return {
            modify: (modifier, mark = true) => {
                if (this.#pending.length === 0) {Arrays.clear(own)}
                const index = this.#pending.length
                const result = this.modify(modifier, mark)
                const modification = this.#pending.at(index)
                if (isDefined(modification)) {own.push(modification)}
                return result
            },
            mark: () => this.mark(),
            revertPending: () => {
                const reverted = own.splice(0).filter(modification => this.#pending.includes(modification))
                if (reverted.length === 0) {return}
                const kept = this.#pending.filter(modification => !reverted.includes(modification))
                reverted.reverse().forEach(modification => modification.inverse(this.#graph, this.#outsideHistory))
                this.#pending.splice(0, this.#pending.length, ...kept)
                this.#notifier.notify()
            }
        }
    }

    disable(): void {
        this.#disabled = true
    }
}