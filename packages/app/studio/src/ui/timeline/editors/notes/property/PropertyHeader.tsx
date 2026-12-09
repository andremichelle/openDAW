import css from "./PropertyHeader.sass?inline"
import {Lifecycle, MutableObservableValue} from "@opendaw/lib-std"
import {createElement} from "@opendaw/lib-jsx"
import {DropDown} from "@/ui/composite/DropDown.tsx"
import {NotePropertyAccessors, PropertyAccessor} from "@/ui/timeline/editors/notes/property/PropertyAccessor.ts"
import {FlexSpacer} from "@opendaw/plugin-ui"
import {Html} from "@opendaw/lib-dom"

const className = Html.adoptStyleSheet(css, "PropertyHeader")

type Construct = {
    lifecycle: Lifecycle
    propertyOwner: MutableObservableValue<PropertyAccessor>
}

export const PropertyHeader = ({lifecycle, propertyOwner}: Construct) => {
    const minValue: HTMLSpanElement = <span/>
    const maxValue: HTMLSpanElement = <span/>
    const updateMinmaxLabels = () => {
        const [min, max] = propertyOwner.getValue().minmaxLabels
        minValue.textContent = min
        maxValue.textContent = max
    }
    lifecycle.own(propertyOwner.subscribe(updateMinmaxLabels))
    updateMinmaxLabels()
    return (
        <div className={className}>
            <FlexSpacer/>
            <DropDown lifecycle={lifecycle}
                      mapping={property => (property.label)}
                      owner={propertyOwner}
                      provider={() => NotePropertyAccessors}
                      width="48px"/>
            <div className="range-labels">
                {maxValue}
                <hr/>
                {minValue}
            </div>
        </div>
    )
}