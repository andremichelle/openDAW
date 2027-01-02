import css from "./ActionButtons.sass?inline"
import {Html} from "@opendaw/lib-dom"
import {EmptyExec, Lifecycle} from "@opendaw/lib-std"
import {createElement} from "@opendaw/lib-jsx"
import {IconSymbol} from "@opendaw/studio-enums"
import {Icon} from "@/ui/components/Icon"
import {StudioService} from "@/service/StudioService"
import {LiveRooms} from "@/service/LiveRooms"
import {NeuralDemux} from "@/service/NeuralDemux.tsx"

const className = Html.adoptStyleSheet(css, "ActionButtons")

type Construct = {
    lifecycle: Lifecycle
    service: StudioService
}

export const ActionButtons = ({service}: Construct) => (
    <div className={className}>
        <button className="action" title="Start with an empty project."
                onclick={() => service.newProject()}>
            <Icon symbol={IconSymbol.New}/><span>New Project</span>
        </button>
        <button className="action" title="Make music with others at the same time. You invite them with a link."
                onclick={() => LiveRooms.connect(service)}>
            <Icon symbol={IconSymbol.Connected}/><span>New Live Room</span>
        </button>
        <button className="action" title="Open a project that was saved as a file (.odb)."
                onclick={() => service.importBundle()}>
            <Icon symbol={IconSymbol.Folder}/><span>Open Project File</span>
        </button>
        <button className="action" title="Split a song into drums, bass, vocals and the rest."
                onclick={() => NeuralDemux.run(service).catch(EmptyExec)}>
            <Icon symbol={IconSymbol.Robot}/><span>Split a Song</span>
        </button>
    </div>
)
