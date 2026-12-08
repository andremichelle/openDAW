import {Func, isDefined, Maybe, Option, panic, Procedure, RuntimeNotifier, tryCatch, unitValue} from "@opendaw/lib-std"
import {Promises} from "@opendaw/lib-runtime"
import {Box, BoxGraph, Field, PointerTypes, PrimitiveField, PrimitiveValues, SchemaBox} from "@opendaw/lib-box"
import {BoxIO, BoxVisitor, ModulationBox} from "@opendaw/studio-boxes"
import {PluginScriptModules} from "./PluginScriptContext"
import {migrateAutomation} from "../migration/MigrateAutomation"
import {PluginBoxes} from "./PluginBoxes"
import {PluginSandboxMigrations} from "./PluginSandboxMigrations"

// the fields of its boxes by name, deprecated ones included, which it reads and clears with writeDeprecated
export interface PluginMigrationContext {
    // by a path of names ("lowPass.order" in a nested object)
    field(box: SchemaBox, path: string): PrimitiveField<PrimitiveValues, PointerTypes>
    // the automation of a field, every event's unit value mapped (a parameter whose range changed)
    remapAutomation(field: Field, map: Func<unitValue, unitValue>): void
    // the modulations aimed at a field: each depth (-1 to 1) mapped, its automation along
    remapModulations(field: Field, depth: Func<number, number>): void
}

// a plugin's migrate.js: called for every box of the plugin's types in a graph that was decoded
export type PluginMigrationModule = { readonly default: (context: PluginMigrationContext, box: SchemaBox) => void }

// a migration touches only its plugin's boxes, gives the same result everywhere and is safe to run twice
export namespace PluginMigrations {
    // the libraries a plugin's migrate.js gets from the host instead of bundling them, those of its script module
    export const Shared: ReadonlyArray<string> = PluginScriptModules.Shared

    const modules: Map<string, PluginMigrationModule> = new Map()
    const sandboxed: Map<string, PluginSandboxMigrations.Runner> = new Map()
    // the sandbox's answers by box state, an answered state stays answered (a migration runs twice)
    const answers: Map<string, PluginSandboxMigrations.Result | string> = new Map()

    export const isModule = (value: unknown): value is PluginMigrationModule =>
        typeof Reflect.get(Object(value), "default") === "function"

    export const install = (boxTypes: ReadonlyArray<string>, module: PluginMigrationModule): void =>
        boxTypes.forEach(boxType => modules.set(boxType, module))

    // a plugin from a file: its migrate.js runs in a sandbox, asked by `prepare` before a graph is migrated
    export const installSandboxed = (boxTypes: ReadonlyArray<string>, runner: PluginSandboxMigrations.Runner): void =>
        boxTypes.forEach(boxType => sandboxed.set(boxType, runner))

    export const isSandboxed = (boxType: string): boolean => sandboxed.has(boxType)

    export const uninstall = (boxTypes: ReadonlyArray<string>): void => boxTypes.forEach(boxType => {
        modules.delete(boxType)
        sandboxed.delete(boxType)
    })

    const sandboxedBoxes = (graph: BoxGraph): ReadonlyArray<SchemaBox> =>
        graph.boxes().filter((box): box is SchemaBox => box instanceof SchemaBox && sandboxed.has(box.name))

    // asks the sandboxes about every box of theirs in `graph` that was not answered yet
    export const prepare = async (graph: BoxGraph): Promise<void> => {
        const pending = sandboxedBoxes(graph).map(box => PluginSandboxMigrations.of(box))
            .filter(snapshot => !answers.has(PluginSandboxMigrations.keyOf(snapshot)))
        const byRunner: Map<PluginSandboxMigrations.Runner, Array<PluginSandboxMigrations.Snapshot>> = new Map()
        pending.forEach(snapshot => Option.wrap(sandboxed.get(snapshot.name)).ifSome(runner =>
            byRunner.set(runner, [...(byRunner.get(runner) ?? []), snapshot])))
        await Promise.all(Array.from(byRunner.entries()).map(async ([runner, snapshots]) => {
            const asked = await Promises.tryCatch(runner(snapshots))
            snapshots.forEach((snapshot, index) => answers.set(PluginSandboxMigrations.keyOf(snapshot),
                asked.status === "rejected" ? String(asked.error) : asked.value[index] ?? "no answer"))
        }))
    }

    // a sandboxed box: the prepared answer written back, the new state remembered as answered
    const migrateSandboxed = (graph: BoxGraph<BoxIO.TypeMap>, box: SchemaBox): void => {
        const answer = answers.get(PluginSandboxMigrations.keyOf(PluginSandboxMigrations.of(box)))
        if (!isDefined(answer)) {return panic("its migration was not prepared")}
        if (typeof answer === "string") {return panic(answer)}
        PluginSandboxMigrations.apply(graph, box, answer)
        answers.set(PluginSandboxMigrations.keyOf(PluginSandboxMigrations.of(box)), PluginSandboxMigrations.Unchanged)
    }

    const asModulation = (box: Box): Maybe<ModulationBox> =>
        box.accept<BoxVisitor<ModulationBox>>({visitModulationBox: modulation => modulation})

    const contextOf = (graph: BoxGraph<BoxIO.TypeMap>): PluginMigrationContext => ({
        field: (box, path) => {
            const field = PluginBoxes.fieldAt(box, path)
            return field instanceof PrimitiveField ? field : panic(`'${path}' of ${box.name} is no plain value`)
        },
        remapAutomation: (field, map) => migrateAutomation(graph, field, map),
        remapModulations: (field, depth) => field.pointerHub.incoming().map(pointer => asModulation(pointer.box))
            .filter(isDefined).forEach(modulation => {
                modulation.depth.setValue(depth(modulation.depth.getValue()))
                migrateAutomation(graph, modulation.depth, unit => (depth(unit * 2.0 - 1.0) + 1.0) / 2.0)
            })
    })

    export const migrate = (graph: BoxGraph<BoxIO.TypeMap>): void => {
        const migrations = graph.boxes()
            .filter((box): box is SchemaBox => box instanceof SchemaBox)
            .flatMap((box): Array<[SchemaBox, Procedure<PluginMigrationContext>]> => {
                const module = modules.get(box.name)
                if (isDefined(module)) {return [[box, context => module.default(context, box)]]}
                return sandboxed.has(box.name) ? [[box, () => migrateSandboxed(graph, box)]] : []
            })
        if (migrations.length === 0) {return}
        const context = contextOf(graph)
        const failed: Set<string> = new Set()
        graph.beginTransaction()
        migrations.forEach(([box, run]) => {
            const migrated = tryCatch(() => run(context))
            if (migrated.status === "failure") {
                console.error(`The migration of ${box.name} failed, the box may be migrated in part`, migrated.error)
                failed.add(box.name)
            }
        })
        graph.endTransaction()
        failed.forEach(name => RuntimeNotifier.notify({message: `${name} could not be updated to this version and may sound different`}))
    }
}
