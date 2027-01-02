import css from "./AudioCompositeEntry.sass?inline"
import {Lifecycle} from "@opendaw/lib-std"
import {createElement} from "@opendaw/lib-jsx"
import {Events, Html} from "@opendaw/lib-dom"
import {IconSymbol} from "@opendaw/studio-enums"
import {InstrumentCompositeBoxAdapter, InstrumentCompositeCellBoxAdapter} from "@opendaw/studio-adapters"
import {Icon} from "@/ui/components/Icon"
import {EntryPeakMeter} from "@/ui/devices/EntryPeakMeter"
import {CompositeCellStrip} from "@/ui/devices/CompositeCellStrip"
import {DeviceLine} from "@/ui/devices/DeviceLine"
import {InstrumentCompositeLayerDnD} from "@/ui/devices/InstrumentCompositeLayerDnD"
import {TextTooltip} from "@/ui/surface/TextTooltip"
import {StudioService} from "@/service/StudioService"

const className = Html.adoptStyleSheet(css, "AudioCompositeEntry")

type Construct = {
    lifecycle: Lifecycle
    service: StudioService
    composite: InstrumentCompositeBoxAdapter
    layer: InstrumentCompositeCellBoxAdapter
}

export const InstrumentCompositeLayer = ({lifecycle, service, composite, layer}: Construct) => {
    const {project} = service
    const {editing, api} = project
    const getIndex = () => layer.indexField.getValue()
    const remove: HTMLElement = <Icon symbol={IconSymbol.Close} className="remove"/>
    const indexLabel: HTMLElement = <div className="index"/>
    const line: HTMLElement = <DeviceLine lifecycle={lifecycle} project={project} host={layer} opens={layer.box}
                                          instrument={layer.input} layout="line"
                                          onOpen={() => service.layerUnfolding.enter(project, layer)}/>
    const element: HTMLElement = (
        <div className={className} data-composite-row="">
            {indexLabel}
            {line}
            <EntryPeakMeter lifecycle={lifecycle} receiver={project.liveStreamReceiver} address={layer.address}/>
            <CompositeCellStrip lifecycle={lifecycle} project={project} cell={layer} noun="layer"/>
            {remove}
        </div>
    )
    lifecycle.ownAll(
        layer.indexField.catchupAndSubscribe(field => indexLabel.textContent = String(field.getValue() + 1)),
        TextTooltip.default(element, () => layer.label),
        InstrumentCompositeLayerDnD.installTarget({element, project, layer, line}),
        InstrumentCompositeLayerDnD.installHandle({
            handle: indexLabel, classReceiver: element, composite, uuid: layer.uuid, getIndex
        }),
        TextTooltip.default(remove, () => "Delete layer"),
        Events.subscribe(remove, "click", () => {
            editing.modify(() => api.deleteCompositeLayer(layer.box))
        })
    )
    return element
}
