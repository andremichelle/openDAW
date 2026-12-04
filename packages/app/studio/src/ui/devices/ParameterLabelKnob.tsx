import {Editing, Lifecycle, unitValue, ValueGuide} from "@opendaw/lib-std"
import {createElement} from "@opendaw/lib-jsx"
import {RelativeUnitValueDragging} from "@/ui/wrapper/RelativeUnitValueDragging.tsx"
import {KnobFrame, LabelKnob} from "@opendaw/plugin-ui"
import {AutomatableParameterFieldAdapter} from "@opendaw/studio-adapters"

type Construct = {
    lifecycle: Lifecycle
    editing: Editing
    parameter: AutomatableParameterFieldAdapter
    options?: ValueGuide.Options
    anchor?: unitValue
}

export const ParameterLabelKnob = ({
                                       lifecycle,
                                       editing,
                                       parameter,
                                       options,
                                       anchor
                                   }: Construct) => (
    <KnobFrame>
        <RelativeUnitValueDragging lifecycle={lifecycle}
                                   editing={editing}
                                   parameter={parameter}
                                   supressValueFlyout={true}
                                   options={options}>
            <LabelKnob lifecycle={lifecycle}
                       parameter={parameter}
                       anchor={anchor ?? 0.0}/>
        </RelativeUnitValueDragging>
    </KnobFrame>
)
