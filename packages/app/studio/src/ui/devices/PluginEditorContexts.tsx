import {Lifecycle, panic} from "@opendaw/lib-std"
import {createElement} from "@opendaw/lib-jsx"
import {
    BooleanField,
    DeviceFields,
    DeviceSchemaBox,
    Field,
    Float32Field,
    Int32Field,
    PointerTypes,
    PrimitiveField,
    StringField
} from "@opendaw/lib-box"
import {PluginDeviceAdapter, PluginEditorContext, SchemaParameters} from "@opendaw/studio-adapters"
import {CanvasPainter} from "@opendaw/studio-core"
import {Colors} from "@opendaw/studio-enums"
import {StudioService} from "@/service/StudioService"
import {ControlBuilder} from "@/ui/devices/ControlBuilder"
import {ParameterToggleButton} from "@/ui/devices/ParameterToggleButton"
import {RadioGroup} from "@/ui/components/RadioGroup"
import {EditWrapper} from "@/ui/wrapper/EditWrapper"
import {DisplayPaint} from "@/ui/devices/DisplayPaint"
import {DropDown} from "@/ui/composite/DropDown"

// The host's side of the plugin framework: the context a plugin's editor draws its controls area with, built on the
// house components (plans/opendaw-plugin-fold.md, section 3).
export namespace PluginEditorContexts {
    export const create = (lifecycle: Lifecycle, service: StudioService, adapter: PluginDeviceAdapter,
                           box: DeviceSchemaBox): PluginEditorContext => {
        const {editing, midiLearning} = service.project
        const numberField = (name: string): PrimitiveField<number, PointerTypes> => {
            const field: Field = box.field(name).unwrap(`no field '${name}'`)
            return field instanceof Int32Field || field instanceof Float32Field ? field : panic(`'${name}' is no number field`)
        }
        return {
            lifecycle,
            box,
            parameters: {
                number: name => SchemaParameters.knob(adapter.parameters, name),
                boolean: name => SchemaParameters.toggle(adapter.parameters, name)
            },
            fields: {
                number: numberField,
                boolean: name => DeviceFields.typed(box, name, BooleanField),
                string: name => DeviceFields.typed(box, name, StringField)
            },
            ui: {
                knob: (parameter, options) => ControlBuilder.createKnob({
                    lifecycle, editing, midiLearning, adapter, parameter, anchor: options?.anchor ?? parameter.anchor
                }),
                toggle: parameter => (
                    <ParameterToggleButton lifecycle={lifecycle} editing={editing} parameter={parameter}/>
                ),
                radioGroup: (field, choices) => (
                    <RadioGroup lifecycle={lifecycle}
                                appearance={{framed: true}}
                                model={EditWrapper.forValue(editing, field)}
                                elements={choices.map(({value, label}) => ({value, element: (<span>{label}</span>)}))}/>
                ),
                dropDown: (field, values, options) => (
                    <DropDown lifecycle={lifecycle}
                              owner={EditWrapper.forValue(editing, field)}
                              provider={() => values}
                              appearance={{framed: true, landscape: true, color: Colors.dark, activeColor: Colors.white}}
                              mapping={options?.label ?? (value => value)}
                              width={options?.width}/>
                ),
                canvas: paint => {
                    const element: HTMLCanvasElement = <canvas/>
                    const painter = lifecycle.own(new CanvasPainter(element, ({context, devicePixelRatio, actualWidth, actualHeight}) =>
                        paint({context, devicePixelRatio, width: actualWidth, height: actualHeight})))
                    return {element, update: painter.requestUpdate}
                }
            },
            theme: {
                color: name => Colors[name].toString(),
                display: opacity => DisplayPaint.strokeStyle(opacity)
            },
            edit: procedure => editing.modify(procedure)
        }
    }
}
