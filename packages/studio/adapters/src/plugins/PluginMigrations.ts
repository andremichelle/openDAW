import {Func, isDefined, Maybe, panic, RuntimeNotifier, tryCatch, unitValue} from "@opendaw/lib-std"
import {Box, BoxGraph, Field, PointerTypes, PrimitiveField, PrimitiveValues, SchemaBox} from "@opendaw/lib-box"
import {BoxIO, BoxVisitor, ModulationBox} from "@opendaw/studio-boxes"
import {PluginScriptModules} from "./PluginScriptContext"
import {migrateAutomation} from "../migration/MigrateAutomation"
import {PluginBoxes} from "./PluginBoxes"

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

    export const isModule = (value: unknown): value is PluginMigrationModule =>
        typeof Reflect.get(Object(value), "default") === "function"

    // `boxTypes` are the plugin's box types, its device box and the others
    export const install = (boxTypes: ReadonlyArray<string>, module: PluginMigrationModule): void =>
        boxTypes.forEach(boxType => modules.set(boxType, module))

    export const uninstall = (boxTypes: ReadonlyArray<string>): void => boxTypes.forEach(boxType => modules.delete(boxType))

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

    // runs the migrations on every box of their plugins in `graph`, in one transaction
    export const migrate = (graph: BoxGraph<BoxIO.TypeMap>): void => {
        const boxes = graph.boxes().filter((box): box is SchemaBox => box instanceof SchemaBox && modules.has(box.name))
        if (boxes.length === 0) {return}
        const context = contextOf(graph)
        const failed: Set<string> = new Set()
        graph.beginTransaction()
        boxes.forEach(box => {
            const module = modules.get(box.name)
            if (!isDefined(module)) {return}
            const migrated = tryCatch(() => module.default(context, box))
            if (migrated.status === "failure") {
                console.error(`The migration of ${box.name} failed, the box may be migrated in part`, migrated.error)
                failed.add(box.name)
            }
        })
        graph.endTransaction()
        failed.forEach(name => RuntimeNotifier.notify({message: `${name} could not be updated to this version and may sound different`}))
    }
}
