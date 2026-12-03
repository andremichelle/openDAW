import {isDefined, panic} from "@opendaw/lib-std"
import {BoxGraph, PointerTypes, PrimitiveField, PrimitiveValues, SchemaBox} from "@opendaw/lib-box"
import {PluginScriptModules} from "./PluginScriptContext"

// What a plugin's migration works through: the fields of its boxes by name, deprecated ones included, which it reads
// and clears with writeDeprecated (plans/opendaw-plugins.md, decision 16)
export interface PluginMigrationContext {
    field(box: SchemaBox, name: string): PrimitiveField<PrimitiveValues, PointerTypes>
}

// a plugin's migrate.js: called for every box of the plugin's types in a graph that was decoded
export type PluginMigrationModule = { readonly default: (context: PluginMigrationContext, box: SchemaBox) => void }

// The migrations of the loaded plugins, run on their older boxes where boxes enter: a decoded project, a preset.
// A migration touches only its plugin's boxes, gives the same result everywhere and is safe to run twice.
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

    const context: PluginMigrationContext = {
        field: (box, name) => {
            const field = box.field(name).unwrap(`${box.name} has no field '${name}'`)
            return field instanceof PrimitiveField ? field : panic(`'${name}' of ${box.name} is no plain value`)
        }
    }

    // runs the migrations on every box of their plugins in `graph`, in one transaction
    export const migrate = (graph: BoxGraph): void => {
        const boxes = graph.boxes().filter((box): box is SchemaBox => box instanceof SchemaBox && modules.has(box.name))
        if (boxes.length === 0) {return}
        graph.beginTransaction()
        boxes.forEach(box => {
            const module = modules.get(box.name)
            if (isDefined(module)) {module.default(context, box)}
        })
        graph.endTransaction()
    }
}
