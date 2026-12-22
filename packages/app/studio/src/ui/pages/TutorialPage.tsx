import {createElement, PageContext, PageFactory, RouteLocation} from "@opendaw/lib-jsx"
import {RuntimeNotifier} from "@opendaw/lib-std"
import {Promises} from "@opendaw/lib-runtime"
import {StudioService} from "@/service/StudioService"
import {TutorialRoute} from "@/tutorial/TutorialRoute"
import {dynamicImportWithRetry} from "@/ui/components/dynamicImportWithRetry"

const loadPlayer = dynamicImportWithRetry(() => import("@/tutorial/TutorialPlayer"), 3)

const open = async (service: StudioService, uuid: string): Promise<void> => {
    const {status, value, error} = await Promises.tryCatch(loadPlayer())
    if (status === "resolved") {return value.TutorialPlayer.open(service, uuid)}
    console.warn(error)
    RouteLocation.get().replaceWith(service.hasProfile ? "/create" : "/")
    await RuntimeNotifier.info({
        headline: "Tutorial", message: "The tutorial could not be loaded. Check your connection and reload the page."
    })
}

export const TutorialPage: PageFactory<StudioService> = ({service, path}: PageContext<StudioService>) => {
    queueMicrotask(() => open(service, path.slice(TutorialRoute.Path.length + 1)))
    return <div/>
}
