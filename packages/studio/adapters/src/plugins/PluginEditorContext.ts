import type {Exec, Func, Lifecycle, Procedure, unitValue} from "@opendaw/lib-std"
import type {DeviceSchemaBox, PointerTypes, PrimitiveField} from "@opendaw/lib-box"
import type {Colors} from "@opendaw/studio-enums"
import type {AutomatableParameterFieldAdapter} from "../AutomatableParameterFieldAdapter"

// The plugin framework: everything a plugin's editor gets from the host to draw its controls area. The host draws the
// device around it (header, menu, meter). An editor is `export default (context: PluginEditorContext) => HTMLElement`
// (plans/opendaw-plugin-fold.md, section 3).
export interface PluginEditorContext {
    readonly lifecycle: Lifecycle
    readonly box: DeviceSchemaBox
    readonly parameters: PluginEditorContext.Parameters
    readonly fields: PluginEditorContext.Fields
    readonly ui: PluginEditorContext.UI
    readonly theme: PluginEditorContext.Theme
    // changes the box's fields as one undo step
    edit(procedure: Exec): void
}

export namespace PluginEditorContext {
    // the automatable fields by their schema field name
    export interface Parameters {
        number(name: string): AutomatableParameterFieldAdapter<number>
        boolean(name: string): AutomatableParameterFieldAdapter<boolean>
    }

    // the plain fields by their schema field name, written through `edit`
    export interface Fields {
        number(name: string): PrimitiveField<number, PointerTypes>
        boolean(name: string): PrimitiveField<boolean, PointerTypes>
        string(name: string): PrimitiveField<string, PointerTypes>
    }

    export interface Choice {
        readonly value: number
        readonly label: string
    }

    // a canvas in device pixels, drawn again on `update`
    export interface Canvas {
        readonly context: CanvasRenderingContext2D
        readonly devicePixelRatio: number
        readonly width: number
        readonly height: number
    }

    export interface Display {
        readonly element: HTMLCanvasElement
        readonly update: Exec
    }

    // the house controls
    export interface UI {
        knob(parameter: AutomatableParameterFieldAdapter<number>, options?: { readonly anchor?: unitValue }): HTMLElement
        toggle(parameter: AutomatableParameterFieldAdapter<boolean>): HTMLElement
        radioGroup(field: PrimitiveField<number, PointerTypes>, choices: ReadonlyArray<Choice>): HTMLElement
        // a menu choosing the string field's value from `values`, shown by `label`
        dropDown(field: PrimitiveField<string, PointerTypes>, values: ReadonlyArray<string>,
                 options?: { readonly label?: Func<string, string>, readonly width?: string }): HTMLElement
        canvas(paint: Procedure<Canvas>): Display
    }

    export interface Theme {
        color(name: keyof typeof Colors): string
        // the display's stroke colour
        display(opacity?: number): string
    }
}
