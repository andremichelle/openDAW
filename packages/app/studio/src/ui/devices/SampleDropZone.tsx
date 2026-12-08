import {asInstanceOf, Lifecycle, Provider, Terminable} from "@opendaw/lib-std"
import {PointerField} from "@opendaw/lib-box"
import {Pointers} from "@opendaw/studio-enums"
import {AudioFileBox} from "@opendaw/studio-boxes"
import {ContextMenu, MenuItem} from "@opendaw/studio-core"
import {SampleDropZone as SampleDropZoneView} from "@opendaw/plugin-ui"
import {SampleSelector, SampleSelectStrategy} from "@/ui/devices/SampleSelector"
import {StudioService} from "@/service/StudioService"

type Construct = {
    lifecycle: Lifecycle
    service: StudioService
    file: PointerField<Pointers.AudioFile>
    menuItems?: Provider<ReadonlyArray<MenuItem>>
}

export const SampleDropZone = ({lifecycle, service, file, menuItems}: Construct): HTMLElement => {
    const view = SampleDropZoneView.create()
    const {element} = view
    const sampleSelector = new SampleSelector(service, SampleSelectStrategy.forDeviceFile(file))
    let loaderSubscription: Terminable = Terminable.Empty
    lifecycle.ownAll(
        Terminable.create(() => loaderSubscription.terminate()),
        file.catchupAndSubscribe(pointer => {
            loaderSubscription.terminate()
            loaderSubscription = Terminable.Empty
            view.error(false)
            pointer.targetVertex.match({
                none: () => view.sample(undefined),
                some: ({box}) => {
                    const fileBox = asInstanceOf(box, AudioFileBox)
                    view.sample(fileBox.fileName.getValue())
                    loaderSubscription = service.project.sampleManager.getOrCreate(fileBox.address.uuid)
                        .subscribe(state => view.error(state.type === "error"))
                }
            })
        }),
        sampleSelector.configureBrowseClick(element),
        ContextMenu.subscribe(element, collector =>
            collector.addItems(sampleSelector.createRemoveMenuData(), ...menuItems?.() ?? [])),
        sampleSelector.configureDrop(element)
    )
    return element
}
