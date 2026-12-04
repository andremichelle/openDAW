import {Func, isDefined, Option, panic} from "@opendaw/lib-std"
import {DeviceSchemaBox, Float32Field, Int32Field, PointerField, PrimitiveField, SchemaBox} from "@opendaw/lib-box"
import {Pointers} from "@opendaw/studio-enums"
import {
    PluginBoxes,
    PluginCatalogue,
    PluginDevices,
    PluginScriptContext,
    PluginScriptModule
} from "@opendaw/studio-adapters"
import {Context} from "../Context"
import {Fields} from "../Fields"
import {Props} from "../Common"
import {GrooveImpls} from "../Grooves"

// The script modules of the plugins a script runs with (plans/opendaw-plugins.md, decision 15): each extends the
// facade of its device box. The worker installs them before the script starts.
export namespace PluginScripts {
    const modules: Map<string, PluginScriptModule> = new Map()

    export const install = (boxType: string, module: PluginScriptModule): void => {modules.set(boxType, module)}
    export const isInstalled = (boxType: string): boolean => modules.has(boxType)
    export const uninstall = (boxType: string): void => {modules.delete(boxType)}

    // a plugin as the scripts see it: its id and key, whether it has a script module, the box types it owns
    export type Plugin = { readonly id: string, readonly key: string, readonly scripted: boolean, readonly boxes: ReadonlyArray<string> }

    const stock = (boxType: string): Option<Plugin> => PluginCatalogue.byBoxType(boxType).map(({id, key, script, boxes}) =>
        ({id, key, scripted: isDefined(script), boxes: (boxes ?? []).map(({class: {name}}) => name)}))

    // extends a plugin's facade by its script module; a plugin with a script module that was not loaded for this
    // script stops it with its name
    export const extend = (context: Context, facade: object, box: DeviceSchemaBox,
                           pluginOf: Func<string, Option<Plugin>> = stock): void => {
        const plugin = pluginOf(box.name)
        const module = modules.get(box.name)
        if (isDefined(module)) {
            module.default(contextOf(context, box, plugin.mapOr(({boxes}) => boxes, [])), facade)
            return
        }
        plugin.ifSome(({id, key, scripted}) => {
            if (scripted) {
                panic(new Error(`The plugin '${id}' is not loaded for this script, name "${key}" in the script text`))
            }
        })
    }

    const grooveAt = (owner: SchemaBox, path: string): PointerField<Pointers.Groove> => {
        const field = PluginBoxes.fieldAt(owner, path)
        return field instanceof PointerField && PluginDevices.isGroove(field) ? field : panic(`'${path}' of ${owner.name} is no groove`)
    }

    // what a script module works through: `ownTypes` are the plugin's box types besides its device box
    export const contextOf = (context: Context, device: DeviceSchemaBox, ownTypes: ReadonlyArray<string>): PluginScriptContext => ({
        box: device,
        edit: procedure => context.edit(procedure),
        bind: (target, fields, redirect) => {Fields.bind(context, target, fields, "", redirect)},
        field: (owner, path) => {
            const field = PluginBoxes.fieldAt(owner, path)
            return field instanceof PrimitiveField ? field : panic(`'${path}' of ${owner.name} is no plain value`)
        },
        readGroove: (owner, path) => GrooveImpls.read(context, grooveAt(owner, path)),
        writeGroove: (owner, path, groove) => GrooveImpls.write(context, grooveAt(owner, path), groove),
        number: (owner, path) => {
            const field = PluginBoxes.fieldAt(owner, path)
            return field instanceof Int32Field || field instanceof Float32Field ? field : panic(`'${path}' of ${owner.name} is no number`)
        },
        collect: PluginBoxes.collect,
        append: (name, field, procedure) => PluginBoxes.append(context.boxGraph, ownTypes, name, field, procedure),
        move: PluginBoxes.move,
        remove: PluginBoxes.remove,
        cached: (box, create) => context.facade(box, create),
        apply: (target, props) => Props.apply(target, props)
    })
}
