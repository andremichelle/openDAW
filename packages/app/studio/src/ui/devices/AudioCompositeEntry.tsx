import css from "./AudioCompositeEntry.sass?inline"
import {Lifecycle, Terminable} from "@opendaw/lib-std"
import {createElement} from "@opendaw/lib-jsx"
import {Events, Html} from "@opendaw/lib-dom"
import {IconSymbol} from "@opendaw/studio-enums"
import {AudioEffectCompositeBoxAdapter, AudioEffectCompositeCellBoxAdapter} from "@opendaw/studio-adapters"
import {Icon} from "@/ui/components/Icon"
import {AudioCompositeEntryDnD} from "@/ui/devices/AudioCompositeEntryDnD"
import {EntryPeakMeter} from "@/ui/devices/EntryPeakMeter"
import {CompositeCellStrip} from "@/ui/devices/CompositeCellStrip"
import {DeviceLine} from "@/ui/devices/DeviceLine"
import {TextTooltip} from "@/ui/surface/TextTooltip"
import {StudioService} from "@/service/StudioService"

const className = Html.adoptStyleSheet(css, "AudioCompositeEntry")

type Construct = {
    lifecycle: Lifecycle
    service: StudioService
    entry: AudioEffectCompositeCellBoxAdapter
    // A SPLIT owns its entries (the engine maps them BY INDEX), so a fixed entry offers no delete.
    fixed: boolean
}

export const AudioCompositeEntry = ({lifecycle, service, entry, fixed}: Construct) => {
    const {project} = service
    const {editing} = project
    const composite = entry.compositeDevice()
    const getIndex = () => entry.indexField.getValue()
    const remove: HTMLElement = fixed ? <div/> : <Icon symbol={IconSymbol.Close} className="remove"/>
    const indexLabel: HTMLElement = <div className="index"/>
    const line: HTMLElement = <DeviceLine lifecycle={lifecycle} project={project} host={entry} opens={entry.box} layout="line"/>
    const element: HTMLElement = (
        <div className={Html.buildClassList(className, fixed && "fixed")} data-composite-row="">
            {indexLabel}
            {line}
            <EntryPeakMeter lifecycle={lifecycle} receiver={project.liveStreamReceiver} address={entry.address}/>
            <CompositeCellStrip lifecycle={lifecycle} project={project} cell={entry} noun="layer"
                                send={composite instanceof AudioEffectCompositeBoxAdapter ? entry.namedParameter.send : undefined}/>
            {remove}
        </div>
    )
    lifecycle.ownAll(
        entry.indexField.catchupAndSubscribe(field =>
            indexLabel.textContent = fixed ? entry.label : String(field.getValue() + 1)),
        fixed ? AudioCompositeEntryDnD.installFixedTarget({element, project, composite, entry, line}) : Terminable.Empty
    )
    if (!fixed) {
        lifecycle.ownAll(
            TextTooltip.default(remove, () => "Delete layer"),
            Events.subscribe(remove, "click", () => {
                const survivors = composite.entries.adapters().filter(other => other !== entry)
                editing.modify(() => {
                    entry.box.delete()
                    survivors.forEach((other, index) => other.indexField.setValue(index))
                })
            }),
            AudioCompositeEntryDnD.installHandle({
                handle: indexLabel, classReceiver: element, composite, uuid: entry.uuid, getIndex
            })
        )
    }
    return element
}
