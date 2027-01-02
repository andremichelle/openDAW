import {Errors, RuntimeNotifier} from "@opendaw/lib-std"
import {Promises} from "@opendaw/lib-runtime"
import {ProjectBundle} from "@opendaw/studio-core"
import {StudioService} from "@/service/StudioService"
import {BundleDownload} from "@/community/BundleDownload"

export namespace DemoProjects {
    export const load = async (service: StudioService, bundleUrl: string) => {
        if (!await service.projectProfileService.approveLosingChanges()) {return}
        const approved = await RuntimeNotifier.approve({
            headline: "Install Demo Project",
            message: "Do you want to download the project bundle file?"
        })
        if (!approved) {return}
        const dialog = RuntimeNotifier.progress({headline: "Loading Demo Project"})
        const {status, value: arrayBuffer, error} = await Promises.tryCatch(
            fetch(bundleUrl).then(response => BundleDownload.read(response, dialog)))
        dialog.terminate()
        if (status === "rejected") {
            return RuntimeNotifier.info({headline: "Could not load bundle file", message: String(error)})
        }
        const {status: decodeStatus, value: profile, error: decodeError} =
            await Promises.tryCatch(ProjectBundle.decode(service, arrayBuffer))
        if (decodeStatus === "rejected") {
            if (Errors.isAbort(decodeError)) {return}
            return RuntimeNotifier.info({headline: "Could not decode bundle file", message: String(decodeError)})
        }
        await service.projectProfileService.replaceMissingFiles(profile.project)
        const {status: saveStatus, error: saveError} = await Promises.tryCatch(profile.saveAs(profile.meta))
        if (saveStatus === "rejected") {
            await RuntimeNotifier.info({
                headline: "Storage Unavailable",
                message: `The demo project could not be saved to local storage (${String(saveError)}). It will open, but your changes will be lost when you close the tab.`
            })
        }
        service.projectProfileService.open(profile)
    }
}
