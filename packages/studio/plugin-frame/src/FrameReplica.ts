import {Exec, isDefined, Option, panic, tryCatch} from "@opendaw/lib-std"
import {applyUpdateTasks, BoxGraph, BoxSchema, PointerTypes, SchemaRegistry, UpdateTasks} from "@opendaw/lib-box"
import {FrameTasks} from "./FrameProtocol"

type Recording = { tasks: Array<FrameTasks[number]>, positions: Map<string, number> }

// The plugin's boxes in a frame: the device box and its own boxes, fed by the studio, edited here and sent back
export class FrameReplica {
    static isSchema(value: unknown): value is BoxSchema<PointerTypes> {
        const schema: unknown = typeof value === "object" && isDefined(value) ? Reflect.get(value, "class") : undefined
        return typeof schema === "object" && isDefined(schema) && typeof Reflect.get(schema, "name") === "string"
    }

    readonly graph: BoxGraph
    readonly #recording: { current: Option<Recording> }

    constructor(schemas: ReadonlyArray<unknown>) {
        schemas.forEach(schema => FrameReplica.isSchema(schema)
            ? SchemaRegistry.register(schema) : panic("The studio sent no box schema"))
        this.graph = new BoxGraph(Option.wrap((name, graph, uuid, constructor) =>
            SchemaRegistry.create(graph, String(name), uuid, constructor).unwrap(`${String(name)} is no box of this plugin`)))
        this.#recording = {current: Option.None}
        this.graph.subscribeToAllUpdatesImmediate({
            onUpdate: update => this.#recording.current.ifSome(({tasks}) => tasks.push(UpdateTasks.of(update)))
        })
    }

    // the studio's changes, not sent back
    apply(tasks: FrameTasks): void {
        this.graph.beginTransaction()
        applyUpdateTasks(this.graph, tasks)
        this.graph.endTransaction()
    }

    // a parameter written at a later position inside the running edit
    notePosition(key: string, position: number): void {
        this.#recording.current.ifSome(({positions}) => positions.set(key, position))
    }

    // runs `procedure` as one transaction and returns what it changed, an edit inside an edit joins it
    record(procedure: Exec): Option<Recording> {
        if (this.graph.inTransaction()) {
            procedure()
            return Option.None
        }
        const recording: Recording = {tasks: [], positions: new Map()}
        this.#recording.current = Option.wrap(recording)
        this.graph.beginTransaction()
        const result = tryCatch(procedure)
        if (result.status === "failure") {
            this.graph.abortTransaction()
            this.#recording.current = Option.None
            throw result.error
        }
        this.graph.endTransaction()
        this.#recording.current = Option.None
        return Option.wrap(recording)
    }
}
