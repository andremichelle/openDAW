import {asInstanceOf, Func, isDefined, isNull, Option, Optional, panic, UUID} from "@opendaw/lib-std"
import {
    BooleanField, DeviceSchemaBox, Field, Float32Field, Int32Field, PointerField, PrimitiveField, SchemaBox, StringField
} from "@opendaw/lib-box"
import {Pointers} from "@opendaw/studio-enums"
import {
    PluginBoxes,
    PluginCatalogue,
    PluginDevices,
    PluginEditorContext,
    PluginScriptContext,
    PluginScriptModule
} from "@opendaw/studio-adapters"
import {Context} from "../Context"
import {Fields} from "../Fields"
import {GrooveImpls} from "../Grooves"
import {AudioFiles} from "../AudioFiles"
import {Accessors, Props} from "../Common"
import {AudioFileBox} from "@opendaw/studio-boxes"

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

    const audioFileAt = (owner: SchemaBox, path: string): PointerField => {
        const field = PluginBoxes.fieldAt(owner, path)
        return field instanceof PointerField && PluginDevices.isAudioFile(field) ? field : panic(`'${path}' of ${owner.name} is no sample`)
    }

    const grooveAt = (owner: SchemaBox, path: string): PointerField<Pointers.Groove> => {
        const field = PluginBoxes.fieldAt(owner, path)
        return field instanceof PointerField && PluginDevices.isGroove(field) ? field : panic(`'${path}' of ${owner.name} is no groove`)
    }

    // what a script module works through: `ownTypes` are the plugin's box types besides its device box
    // the getters every facade has (Common.ts Facade), where a plugin's nested facade does not define them
    export const withFacadeMembers = <T extends object>(box: SchemaBox, target: T): T => {
        const members: PropertyDescriptorMap = {
            uuid: {get: () => UUID.toString(box.address.uuid)},
            box: {get: () => box.isAttached() ? box : panic(`${box.name} (${UUID.toString(box.address.uuid)}) has been removed`)},
            attached: {get: () => box.isAttached()}
        }
        Object.entries(members)
            .filter(([key]) => !Object.hasOwn(target, key))
            .forEach(([key, descriptor]) => Object.defineProperty(target, key, descriptor))
        return target
    }

    const boxOf = (box: PluginEditorContext.Box): SchemaBox => box instanceof SchemaBox ? box : panic(`${box.name} is no plugin box`)
    const fieldOf = (field: PluginEditorContext.Field): Field => field instanceof Field ? field : panic(`${field.fieldName} is no field`)

    // the box an editor helper names, the device without one
    const ownerOf = (device: DeviceSchemaBox, owner: Optional<PluginEditorContext.Box>): SchemaBox =>
        !isDefined(owner) ? device : owner instanceof SchemaBox ? owner : panic(`${owner.name} is no box of ${device.name}`)

    export const contextOf = (context: Context, device: DeviceSchemaBox, ownTypes: ReadonlyArray<string>): PluginScriptContext => ({
        box: device,
        edit: procedure => context.edit(procedure),
        bind: (target, fields, redirect) => {Fields.bind(context, target, fields, "", redirect)},
        choice: (target, key, field, values) => Fields.choice(context, target, key, field, values),
        field: (owner, path) => {
            const field = PluginBoxes.fieldAt(boxOf(owner), path)
            return field instanceof PrimitiveField ? field : panic(`'${path}' of ${owner.name} is no plain value`)
        },
        readSample: (owner, path) => {
            const fileBox = Accessors.pointerBox(audioFileAt(boxOf(owner), path), AudioFileBox)
            return isNull(fileBox) ? null : AudioFiles.toSample(context, fileBox)
        },
        writeSample: (owner, path, sample) => AudioFiles.assign(context, audioFileAt(boxOf(owner), path),
            () => isNull(sample) ? null : AudioFiles.use(context, AudioFiles.validate(sample, path))),
        fields: {
            number: (name, owner) => {
                const field = PluginBoxes.fieldAt(ownerOf(device, owner), name)
                return field instanceof Int32Field || field instanceof Float32Field ? field : panic(`'${name}' is no number`)
            },
            boolean: (name, owner) => asInstanceOf(PluginBoxes.fieldAt(ownerOf(device, owner), name), BooleanField),
            string: (name, owner) => asInstanceOf(PluginBoxes.fieldAt(ownerOf(device, owner), name), StringField),
            pointer: (name, owner) => asInstanceOf(PluginBoxes.fieldAt(ownerOf(device, owner), name), PointerField)
        },
        boxes: PluginBoxes.access(context.boxGraph, ownTypes),
        readGroove: (owner, path) => GrooveImpls.read(context, grooveAt(boxOf(owner), path)),
        writeGroove: (owner, path, groove) => GrooveImpls.write(context, grooveAt(boxOf(owner), path), groove),
        number: (owner, path) => {
            const field = PluginBoxes.fieldAt(boxOf(owner), path)
            return field instanceof Int32Field || field instanceof Float32Field ? field : panic(`'${path}' of ${owner.name} is no number`)
        },
        collect: field => PluginBoxes.collect(fieldOf(field)),
        append: (name, field, procedure) => PluginBoxes.append(context.boxGraph, ownTypes, name, fieldOf(field), procedure),
        move: (box, index) => PluginBoxes.move(boxOf(box), index),
        remove: box => PluginBoxes.remove(boxOf(box)),
        cached: (box, create) => context.facade(boxOf(box), () => PluginScripts.withFacadeMembers(boxOf(box), create())),
        apply: (target, props) => Props.apply(target, props)
    })
}
