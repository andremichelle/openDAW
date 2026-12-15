import css from "./Dashboard.sass?inline"
import {Lifecycle} from "@opendaw/lib-std"
import {createElement} from "@opendaw/lib-jsx"
import {StudioService} from "@/service/StudioService.ts"
import {Html} from "@opendaw/lib-dom"
import {Resources} from "@/ui/dashboard/Resources"
import {IntroTiles} from "@/ui/dashboard/IntroTiles"
import {ActionButtons} from "@/ui/dashboard/ActionButtons"
import {Backup} from "@/ui/dashboard/Backup"
import {Sponsors} from "@/ui/dashboard/Sponsors"
import {Contributors} from "@/ui/dashboard/Contributors"
import {SampleProviders} from "@/ui/dashboard/SampleProviders"
import {HelpFeedback} from "@/ui/dashboard/HelpFeedback"
import {Links} from "@/ui/dashboard/Links"
import {ScrollFade} from "@/ui/components/ScrollFade"
import {installScrollbars} from "@/ui/components/Scrollbars"
import {CommunityPanel} from "@/ui/dashboard/CommunityPanel"

const className = Html.adoptStyleSheet(css, "Dashboard")

type Construct = {
    lifecycle: Lifecycle
    service: StudioService
}

export const Dashboard = ({lifecycle, service}: Construct) => (
    <div className={className}>
        <div className="scroll" onInit={scroll => ScrollFade.install(lifecycle, scroll)}
             onConnect={scroll => lifecycle.own(installScrollbars(scroll, {autoHide: false}))}>
            <div className="intro">
                <header className="hero">
                    <h1>openDAW</h1>
                    <div className="tagline">Create Music Online</div>
                </header>
                <ActionButtons lifecycle={lifecycle} service={service}/>
            </div>
            <div className="main">
                <div className="panel">
                    <div className="work">
                        <Resources lifecycle={lifecycle} service={service}/>
                    </div>
                    <div className="people">
                        <Contributors/>
                        <Sponsors/>
                    </div>
                </div>
                <div className="panel">
                    <CommunityPanel lifecycle={lifecycle} service={service}/>
                </div>
            </div>
            <IntroTiles/>
            <div className="rail">
                <div className="column"><HelpFeedback/></div>
                <div className="column"><Backup lifecycle={lifecycle} service={service}/></div>
                <div className="column"><Links/></div>
                <div className="column"><SampleProviders/></div>
            </div>
        </div>
    </div>
)