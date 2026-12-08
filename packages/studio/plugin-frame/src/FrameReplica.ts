import {Exec, isDefined, Option, panic, Procedure, tryCatch} from "@opendaw/lib-std"
import {applyUpdateTasks, BoxGraph, BoxSchema, PointerTypes, SchemaRegistry, UpdateTasks} from "@opendaw/lib-box"
import {FrameTasks} from "./FrameProtocol"

export type Recording = { tasks: Array<FrameTasks[number]>, positions: Map<string, number> }

// The plugin's boxes in a frame: the device box and its own boxes, fed by the studio, edited here and sent back
export class FrameReplica {
    static isSchema(value: unknown): value is BoxSchema<PointerTypes> {
        const schema: unknown = typeof value === "object" && isDefined(value) ? Reflect.get(value, "class") : undefined
        return typeof schema === "object" && isDefined(schema) && typeof Reflect.get(schema, "name") === "string"
    }

    readonly graph: BoxGraph
    readonly #recording: { current: Option<Recording> }
    readonly #deferred: Array<Exec>

    constructor(schemas: ReadonlyArray<unknown>) {
        schemas.forEach(schema => FrameReplica.isSchema(schema)
            ? SchemaRegistry.register(schema) : panic("The studio sent no box schema"))
        this.graph = new BoxGraph(Option.wrap((name, graph, uuid, constructor) =>
            SchemaRegistry.create(graph, String(name), uuid, constructor).unwrap(`${String(name)} is no box of this plugin`)))
        this.#recording = {current: Option.None}
        this.#deferred = []
        this.graph.subscribeToAllUpdatesImmediate({
            onUpdate: update => this.#recording.current.ifSome(({tasks}) => tasks.push(UpdateTasks.of(update)))
        })
    }

    // the studio's changes, not sent back, a failure rolls them back and throws
    apply(tasks: FrameTasks): void {
        this.graph.beginTransaction()
        const result = tryCatch(() => {
            applyUpdateTasks(this.graph, tasks)
            this.graph.endTransaction()
        })
        if (result.status === "failure") {
            if (this.graph.inTransaction()) {this.graph.abortTransaction()}
            this.#deferred.length = 0
            throw result.error
        }
        this.#deferred.splice(0).forEach(procedure => procedure())
    }

    // an edit made while the studio's changes are applied, it runs once they are
    isApplying(): boolean {return this.graph.inTransaction() && this.#recording.current.isEmpty()}

    defer(procedure: Exec): void {this.#deferred.push(procedure)}

    // a parameter written at a later position inside the running edit
    notePosition(key: string, position: number): void {
        this.#recording.current.ifSome(({positions}) => positions.set(key, position))
    }

    // runs `procedure` as one transaction and passes what it changed to `recorded`, an edit inside an edit joins it
    record(procedure: Exec, recorded: Procedure<Recording>): void {
        if (this.isApplying()) {
            this.defer(() => this.record(procedure, recorded))
            return
        }
        if (this.graph.inTransaction()) {
            procedure()
            return
        }
        const recording: Recording = {tasks: [], positions: new Map()}
        this.#recording.current = Option.wrap(recording)
        this.graph.beginTransaction()
        const result = tryCatch(() => {
            procedure()
            this.graph.endTransaction()
        })
        this.#recording.current = Option.None
        if (result.status === "failure") {
            if (this.graph.inTransaction()) {this.graph.abortTransaction()}
            throw result.error
        }
        recorded(recording)
    }
}
