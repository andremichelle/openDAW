import css from "./OpenBundlePage.sass?inline"
import {createElement, PageContext, PageFactory, RouteLocation} from "@opendaw/lib-jsx"
import {Html} from "@opendaw/lib-dom"
import {RuntimeNotifier} from "@opendaw/lib-std"
import {StudioService} from "@/service/StudioService.ts"
import {CommunityConnection} from "@/community/CommunityConnection"
import {CommunityTemplateAPI} from "@/community/CommunityTemplateAPI"

const className = Html.adoptStyleSheet(css, "OpenTemplatePage")

const Headline = "Open Template"

// /open-template?uuid=<id>: a template page's Open in the openDAW studio on the openDAW Community (its plans/23, founder
// 2026-12-11). It opens as a template from the templates browser does: a new project, saved as one. The studio finds
// it in the community's templates through its own connection, which sends its token.
export const OpenTemplatePage: PageFactory<StudioService> = ({service}: PageContext<StudioService>) => (
    <div className={className} onInit={async (_element) => {
        const home = () => RouteLocation.get().navigateTo("/")
        const uuid = (new URLSearchParams(location.search).get("uuid") ?? "").toLowerCase()
        const connection = CommunityConnection.current.unwrapOrNull()
        if (connection === null) {
            await RuntimeNotifier.info({
                headline: Headline,
                message: "Templates from the openDAW Community open through this studio's connection to it. " +
                    "Connect this studio from your account there, then open the template again."
            })
            home()
            return
        }
        const progress = RuntimeNotifier.progress({headline: Headline, message: "Finding the template…"})
        const api = CommunityTemplateAPI.get()
        api.forget()
        const templates = await api.list(connection)
        progress.terminate()
        const entry = templates.find(each => each.uuid.toLowerCase() === uuid)
        if (entry === undefined) {
            await RuntimeNotifier.info({
                headline: Headline,
                message: `This template is unavailable on ${connection.apiBase} right now. ` +
                    "Reload its page there, then open it again."
            })
            home()
            return
        }
        await service.projectProfileService.openCommunityTemplate(entry, connection)
        if (service.projectProfileService.getValue().isEmpty()) {home()}
    }}/>
)
