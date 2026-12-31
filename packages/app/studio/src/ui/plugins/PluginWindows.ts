import {Func, Terminator, UUID} from "@opendaw/lib-std"
import {DeviceSchemaBox} from "@opendaw/lib-box"
import {PluginDeviceAdapter} from "@opendaw/studio-adapters"
import {IconSymbol} from "@opendaw/studio-enums"
import {StudioService} from "@/service/StudioService"
import {FloatingWindow, FloatingWindowHandle} from "@/ui/components/FloatingWindow"
import {PluginWindowPresets} from "@/ui/plugins/PluginWindowPresets"

// A plugin's window of one device: brought to front when it is open, closed with the device or the project
export namespace PluginWindows {
    const windows = UUID.newSet<{ uuid: UUID.Bytes, handle: FloatingWindowHandle }>(entry => entry.uuid)

    export const open = (service: StudioService, adapter: PluginDeviceAdapter, box: DeviceSchemaBox,
                         {title, icon, width, height, resizable, minWidth, minHeight}: {
                             title: string, icon: string, width: number, height: number,
                             resizable?: boolean, minWidth?: number, minHeight?: number
                         },
                         content: Func<Terminator, HTMLElement>): void => {
        const existing = windows.opt(box.address.uuid)
        if (existing.nonEmpty()) {
            existing.unwrap().handle.toFront()
            return
        }
        const session = new Terminator()
        const handle = FloatingWindow({
            title, icon: IconSymbol.fromName(icon), width, height, minWidth, minHeight, resizable: resizable === true,
            controls: PluginWindowPresets({lifecycle: session, service, adapter, box}), onClose: () => session.terminate()
        }, content(session))
        session.ownAll(
            box.subscribeDeletion(() => handle.close()),
            service.projectProfileService.subscribe(() => handle.close()),
            {terminate: () => windows.removeByKey(box.address.uuid)}
        )
        windows.add({uuid: box.address.uuid, handle})
    }
}
