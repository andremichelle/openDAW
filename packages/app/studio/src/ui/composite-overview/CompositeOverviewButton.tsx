import css from "./CompositeOverviewButton.sass?inline"
import {DefaultObservableValue, Lifecycle} from "@opendaw/lib-std"
import {createElement} from "@opendaw/lib-jsx"
import {Html} from "@opendaw/lib-dom"
import {IconSymbol} from "@opendaw/studio-enums"
import {DeviceBoxAdapter} from "@opendaw/studio-adapters"
import {Button} from "@opendaw/plugin-ui"
import {IconCartridge} from "@/ui/components/Icon"
import {StudioService} from "@/service/StudioService"

const className = Html.adoptStyleSheet(css, "CompositeOverviewButton")

type Construct = {
    lifecycle: Lifecycle
    service: StudioService
    composite: DeviceBoxAdapter
}

export const CompositeOverviewButton = ({lifecycle, service, composite}: Construct) => {
    const {layerUnfolding} = service
    const icon = new DefaultObservableValue(IconSymbol.CompositeOverview)
    const updateIcon = () => icon.setValue(layerUnfolding.isUnfolded(composite)
        ? IconSymbol.CompositeOverviewClose : IconSymbol.CompositeOverview)
    lifecycle.own(layerUnfolding.subscribe(updateIcon))
    updateIcon()
    return (
        <Button lifecycle={lifecycle}
                onClick={() => layerUnfolding.toggle(composite)}
                appearance={{tooltip: "Unfold Layers", cursor: "pointer"}}
                style={{fontSize: "14px"}}>
            <IconCartridge lifecycle={lifecycle} symbol={icon} className={className}/>
        </Button>
    )
}
