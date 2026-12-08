import {UiHost} from "@opendaw/plugin-ui"
import {createElement} from "@opendaw/lib-jsx"
import {StudioPreferences} from "@opendaw/studio-core"
import {TextTooltip} from "@/ui/surface/TextTooltip"
import {ValueTooltip} from "@/ui/surface/ValueTooltip"
import {Surface} from "@/ui/surface/Surface"
import {FloatingTextInput} from "@/ui/components/FloatingTextInput"

export namespace StudioUiHost {
    // the studio's overlays behind the components of @opendaw/plugin-ui
    export const install = (): void => UiHost.install({
        tooltip: (element, provider) => TextTooltip.simple(element, provider),
        valueTooltip: (element, provider) => ValueTooltip.default(element, provider),
        textInput: (element, {position, value, unit, numeric, resolvers}) => {
            Surface.get(element).flyout.appendChild(
                <FloatingTextInput position={position} value={value} unit={unit} numeric={numeric} resolvers={resolvers}/>)
        },
        subscribeWheelControls: observer =>
            StudioPreferences.catchupAndSubscribe(observer, "pointer", "modifying-controls-wheel")
    })
}
