import {createElement, PageFactory, RouteLocation} from "@opendaw/lib-jsx"
import {StudioService} from "@/service/StudioService.ts"
import {RuntimeNotifier} from "@opendaw/lib-std"
import {Promises} from "@opendaw/lib-runtime"
import {CommunityLink} from "@/community/CommunityLink"
import {CommunityConnection} from "@/community/CommunityConnection"
import {PublishCommunity} from "@/community/PublishCommunity"

export const CommunityConnectRoute = "/community-connect"

const TryAgain = "Try again from the community's Settings."

const exchange = async (): Promise<void> => {
    const params = new URLSearchParams(location.search)
    const code = params.get("code")
    const from = CommunityLink.acceptOrigin(params.get("from"), import.meta.env.DEV)
    history.replaceState(null, "", CommunityConnectRoute)
    setTimeout(() => RouteLocation.get().replaceWith("/"), 0)
    if (from.isEmpty() || !CommunityLink.isCode(code)) {
        return RuntimeNotifier.info({
            headline: "Could not connect",
            message: `This link does not come from the openDAW Community. ${TryAgain}`
        })
    }
    const dialog = RuntimeNotifier.progress({headline: "Connecting to the openDAW Community..."})
    const {status, value: connection, error} = await Promises.tryCatch(
        PublishCommunity.connect(from.unwrap("from"), code))
    dialog.terminate()
    if (status === "rejected") {
        return RuntimeNotifier.info({
            headline: "Could not connect",
            message: `${error instanceof Error ? error.message : String(error)} ${TryAgain}`
        })
    }
    if (!CommunityConnection.store(connection)) {
        return RuntimeNotifier.info({
            headline: "Could not connect",
            message: "This browser does not allow openDAW to store the connection (site data is blocked)."
        })
    }
    return RuntimeNotifier.info({
        headline: "Connected",
        message: `Connected to the openDAW Community as @${connection.handle}. Publish from the project info panel.`
    })
}

export const CommunityConnectPage: PageFactory<StudioService> = () => (
    <div onInit={(_element: HTMLElement) => exchange().catch(error => RuntimeNotifier.info({headline: "Could not connect", message: String(error)}))}/>
)
