import {createElement, PageContext, PageFactory} from "@opendaw/lib-jsx"
import {StudioService} from "@/service/StudioService"
import {Tutorials} from "@/tutorial/Tutorials"
import {TutorialPlayer} from "@/tutorial/TutorialPlayer"

export const TutorialPage: PageFactory<StudioService> = ({service, path}: PageContext<StudioService>) => {
    queueMicrotask(() => TutorialPlayer.open(service, path.slice(Tutorials.Route.length + 1)))
    return <div/>
}
