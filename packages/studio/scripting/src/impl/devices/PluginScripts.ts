import {asInstanceOf, clamp, Func, int, isDefined, Option, panic, UUID} from "@opendaw/lib-std"
import {DeviceSchemaBox, Field, Int32Field, PointerField, PrimitiveField, SchemaBox, SchemaRegistry} from "@opendaw/lib-box"
import {PluginCatalogue, PluginScriptContext, PluginScriptModule} from "@opendaw/studio-adapters"
import {Context} from "../Context"
import {Fields} from "../Fields"
import {Props} from "../Common"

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

    const indexOf = (box: SchemaBox): Int32Field => {
        const field = box.field("index").unwrapOrNull()
        return field instanceof Int32Field ? field : panic(`${box.name} has no index`)
    }

    const collect = (field: Field): ReadonlyArray<SchemaBox> => field.pointerHub.incoming()
        .map(({box}) => box)
        .filter((box): box is SchemaBox => box instanceof SchemaBox && box.field("index").nonEmpty())
        .sort((a, b) => indexOf(a).getValue() - indexOf(b).getValue())

    // the field the box's pointer targets, the collection it is numbered in
    const collectionOf = (box: SchemaBox): Field => Option.wrap(box.fields()
        .flatMap(field => field instanceof PointerField ? [field.targetVertex.unwrapOrNull()] : [])
        .find((vertex): vertex is Field => vertex instanceof Field))
        .unwrap(`${box.name} is in no collection`)

    const renumber = (boxes: ReadonlyArray<SchemaBox>): void => boxes.forEach((each, index) => indexOf(each).setValue(index))

    // what a script module works through: `ownTypes` are the plugin's box types besides its device box
    export const contextOf = (context: Context, device: DeviceSchemaBox, ownTypes: ReadonlyArray<string>): PluginScriptContext => ({
        box: device,
        edit: procedure => context.edit(procedure),
        bind: (target, fields) => {Fields.bind(context, target, fields)},
        field: (owner, name) => {
            const field = owner.field(name).unwrap(`${owner.name} has no field '${name}'`)
            return field instanceof PrimitiveField ? field : panic(`'${name}' of ${owner.name} is no plain value`)
        },
        collect,
        append: (name, field, procedure) => {
            if (!ownTypes.includes(name)) {return panic(`${name} is no box type of the plugin of ${device.name}`)}
            const at = collect(field).length
            const created = asInstanceOf(SchemaRegistry.create(context.boxGraph, name, UUID.generate(), box => {
                const pointer = box.fields().find((each): each is PointerField => each instanceof PointerField
                    && field.pointerRules.accepts.includes(each.pointerType))
                if (!isDefined(pointer)) {return panic(`${name} cannot point into ${field.fieldName}`)}
                pointer.refer(field)
                indexOf(asInstanceOf(box, SchemaBox)).setValue(at)
            }).unwrap(`${name} is not registered`), SchemaBox)
            procedure?.(created)
            return created
        },
        move: (box: SchemaBox, index: int) => {
            const others = collect(collectionOf(box)).filter(each => each !== box)
            const at = clamp(Math.round(index), 0, others.length)
            renumber([...others.slice(0, at), box, ...others.slice(at)])
        },
        remove: (box: SchemaBox) => {
            const others = collect(collectionOf(box)).filter(each => each !== box)
            box.delete()
            renumber(others)
        },
        cached: (box, create) => context.facade(box, create),
        apply: (target, props) => Props.apply(target, props)
    })
}
