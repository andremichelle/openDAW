import {EmptyExec, Exec, Func, isDefined, Maybe, Option, panic, Procedure, RuntimeNotifier, tryCatch, unitValue} from "@opendaw/lib-std"
import {Promises} from "@opendaw/lib-runtime"
import {Box, BoxGraph, Field, PointerTypes, PrimitiveField, PrimitiveValues, SchemaBox} from "@opendaw/lib-box"
import {BoxIO, BoxVisitor, ModulationBox} from "@opendaw/studio-boxes"
import {PluginScriptModules} from "./PluginScriptContext"
import {migrateAutomation} from "../migration/MigrateAutomation"
import {PluginBoxes} from "./PluginBoxes"
import {PluginBoxNames} from "./PluginBoxNames"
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
    const released: Map<string, Exec> = new Map()
    // the sandbox's answers by box type and box state, an answered state stays answered (a migration runs twice)
    const answers: Map<string, Map<string, PluginSandboxMigrations.Result | string>> = new Map()

    const answersOf = (boxType: string): Map<string, PluginSandboxMigrations.Result | string> => {
        const known = answers.get(boxType)
        if (isDefined(known)) {return known}
        const created: Map<string, PluginSandboxMigrations.Result | string> = new Map()
        answers.set(boxType, created)
        return created
    }

    export const isModule = (value: unknown): value is PluginMigrationModule =>
        typeof Reflect.get(Object(value), "default") === "function"

    export const install = (boxTypes: ReadonlyArray<string>, module: PluginMigrationModule): void =>
        boxTypes.forEach(boxType => modules.set(boxType, module))

    // a plugin from a file's migrate.js runs in a sandbox, `release` closes it when none of its box types is left
    export const installSandboxed = (boxTypes: ReadonlyArray<string>, runner: PluginSandboxMigrations.Runner,
                                     release: Exec = EmptyExec): void => {
        uninstall(boxTypes)
        boxTypes.forEach(boxType => {
            sandboxed.set(boxType, runner)
            released.set(boxType, release)
        })
    }

    export const isSandboxed = (boxType: string): boolean => sandboxed.has(boxType)

    export const uninstall = (boxTypes: ReadonlyArray<string>): void => {
        const releases: Set<Exec> = new Set()
        boxTypes.forEach(boxType => {
            modules.delete(boxType)
            sandboxed.delete(boxType)
            answers.delete(boxType)
            Option.wrap(released.get(boxType)).ifSome(release => releases.add(release))
            released.delete(boxType)
        })
        releases.forEach(release => {if (!Array.from(released.values()).includes(release)) {release()}})
    }

    const sandboxedBoxes = (graph: BoxGraph): ReadonlyArray<SchemaBox> =>
        graph.boxes().filter((box): box is SchemaBox => box instanceof SchemaBox && sandboxed.has(box.name))

    // asks the sandboxes about every box of theirs in `graph` that was not answered yet
    export const prepare = async (graph: BoxGraph): Promise<void> => {
        const pending = sandboxedBoxes(graph).map(box => PluginSandboxMigrations.of(box))
            .filter(snapshot => !answersOf(snapshot.name).has(PluginSandboxMigrations.keyOf(snapshot)))
        const byRunner: Map<PluginSandboxMigrations.Runner, Array<PluginSandboxMigrations.Snapshot>> = new Map()
        pending.forEach(snapshot => Option.wrap(sandboxed.get(snapshot.name)).ifSome(runner =>
            byRunner.set(runner, [...(byRunner.get(runner) ?? []), snapshot])))
        await Promise.all(Array.from(byRunner.entries()).map(async ([runner, snapshots]) => {
            const asked = await Promises.tryCatch(runner(snapshots
                .map(snapshot => ({...snapshot, name: PluginBoxNames.plainOf(snapshot.name)}))))
            snapshots.forEach((snapshot, index) => answersOf(snapshot.name).set(PluginSandboxMigrations.keyOf(snapshot),
                asked.status === "rejected" ? String(asked.error) : asked.value[index] ?? "no answer"))
        }))
    }

    // a sandboxed box: the prepared answer written back, the new state remembered as answered
    const migrateSandboxed = (graph: BoxGraph<BoxIO.TypeMap>, box: SchemaBox): void => {
        const known = answersOf(box.name)
        const key = PluginSandboxMigrations.keyOf(PluginSandboxMigrations.of(box))
        const answer = known.get(key)
        if (!isDefined(answer)) {return panic("its migration was not prepared")}
        if (typeof answer === "string") {
            known.delete(key)
            return panic(answer)
        }
        PluginSandboxMigrations.apply(graph, box, answer)
        known.set(PluginSandboxMigrations.keyOf(PluginSandboxMigrations.of(box)), PluginSandboxMigrations.Unchanged)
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

    const migrationsOf = (graph: BoxGraph<BoxIO.TypeMap>, boxes: ReadonlyArray<Box>)
        : ReadonlyArray<[SchemaBox, Procedure<PluginMigrationContext>]> => boxes
        .filter((box): box is SchemaBox => box instanceof SchemaBox)
        .flatMap((box): Array<[SchemaBox, Procedure<PluginMigrationContext>]> => {
            const module = modules.get(box.name)
            if (isDefined(module)) {return [[box, context => module.default(context, box)]]}
            return sandboxed.has(box.name) ? [[box, () => migrateSandboxed(graph, box)]] : []
        })

    // inside the caller's transaction, a box that fails throws and the caller rolls back
    export const migrateOnly = (graph: BoxGraph<BoxIO.TypeMap>, boxes: ReadonlyArray<Box>): void => {
        const context = contextOf(graph)
        migrationsOf(graph, boxes).forEach(([_box, run]) => run(context))
    }

    export const migrate = (graph: BoxGraph<BoxIO.TypeMap>): void => {
        const migrations = migrationsOf(graph, graph.boxes())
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
