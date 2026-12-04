import type {Func, int, Procedure, Provider} from "@opendaw/lib-std"
import type {DeviceSchemaBox, PointerTypes, PrimitiveField, PrimitiveValues, SchemaBox} from "@opendaw/lib-box"
import type {PluginEditorContext} from "./PluginEditorContext"

// The script side of the plugin framework: a plugin's script.js default export extends the host's facade of its device
// box with what its declarations (script.d.ts) promise. The host keeps the common parts (label, enabled, minimized,
// index, move, remove, audio unit) and the fields bound from the schema (plans/opendaw-plugin-euclid.md, step 3).
export interface PluginScriptContext {
    readonly box: DeviceSchemaBox
    // changes the project as part of the running script
    edit<R>(procedure: Provider<R>): R
    // accessors on `target`, one per field, validated like every scripted value, lists and objects nested
    bind(target: object, fields: PluginScriptContext.Spec, redirect?: Func<PluginScriptContext.Field, PluginScriptContext.Field>): void
    // an accessor on `target` that takes only one of `values`, as its editor shows only those (a stepped rate)
    choice(target: object, key: string, field: PrimitiveField<number, PointerTypes>, values: ReadonlyArray<number>): void
    // a primitive field of one of the plugin's boxes by its path ("lowShelf.gain", "stepKinds.3")
    field(box: PluginEditorContext.Box, path: string): PrimitiveField<PrimitiveValues, PointerTypes>
    // a number field of one of the plugin's boxes by its path ("patterns.3.length")
    number(box: PluginEditorContext.Box, path: string): PrimitiveField<number, PointerTypes>
    // the groove a groove pointer of one of the plugin's boxes refers to, as scripts see grooves, or null
    readGroove(box: PluginEditorContext.Box, path: string): unknown
    // points a groove pointer at a groove a script passed (one of the project's), or at none with null
    writeGroove(box: PluginEditorContext.Box, path: string, groove: unknown): void
    // the fields and boxes as an editor reaches them, for helpers a plugin's editor and its script module share
    readonly fields: PluginEditorContext.Fields
    readonly boxes: PluginEditorContext.Boxes
    // the sample an audio file pointer of one of the plugin's boxes refers to, as scripts see samples, or null
    readSample(box: PluginEditorContext.Box, path: string): unknown
    // points an audio file pointer at a sample a script passed, or at none with null; a sample nothing uses any more goes
    writeSample(box: PluginEditorContext.Box, path: string, sample: unknown): void
    // the plugin's boxes pointing into `field`, in their index order
    collect(field: PluginEditorContext.Field): ReadonlyArray<SchemaBox>
    // a new box of one of the plugin's own types, pointing into `field` after the others
    append(name: string, field: PluginEditorContext.Field, procedure?: Procedure<SchemaBox>): SchemaBox
    // moves a collected box to `index`, every box of its collection renumbered
    move(box: PluginEditorContext.Box, index: int): void
    // deletes a collected box, the others close the gap
    remove(box: PluginEditorContext.Box): void
    // one object per box, the same on every call, with the uuid, box and attached getters every facade has
    cached<T extends object>(box: PluginEditorContext.Box, create: Provider<T>): T
    // sets the properties a script passed (`addLane({note: 38})`) on `target`, nested lists and objects included,
    // an unknown property is refused
    apply<T extends object>(target: T, props: unknown): T
}

export type PluginScriptModule = { readonly default: (context: PluginScriptContext, facade: object) => void }

export namespace PluginScriptModules {
    // the libraries a plugin's script.js gets from the host instead of bundling them
    export const Shared: ReadonlyArray<string> = ["@opendaw/lib-std"]

    export const isModule = (value: unknown): value is PluginScriptModule =>
        typeof Reflect.get(Object(value), "default") === "function"
}

export namespace PluginScriptContext {
    export type Field = PrimitiveField<PrimitiveValues, PointerTypes>
    // a field, a list of fields or specs, or an object of them, by script name
    export type Spec = { readonly [name: string]: Field | ReadonlyArray<Field | Spec> | Spec }
}
