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
import {CommunityDashboardAPI} from "@/community/CommunityDashboardAPI"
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
                <section>
                    <header><h2>Your Computer</h2></header>
                    <p>Your projects are saved on your computer, in this browser.<br/>
                        They are only uploaded when you share them or back them up.</p>
                    <div className="panel"><Resources lifecycle={lifecycle} service={service}/></div>
                </section>
                <section>
                    <header>
                        <h2>The Community</h2>
                        <span className="new">NEW</span>
                        <a href={CommunityDashboardAPI.Home} target="_blank" rel="noopener">openDAW.community</a>
                    </header>
                    <p>These people fill this place with samples, plugins and demo tracks, because they all love music.<br/>
                        You do not have to join to use the studio.</p>
                    <div className="panel"><CommunityPanel lifecycle={lifecycle} service={service}/></div>
                </section>
            </div>
            <div className="rail">
                <div className="column"><HelpFeedback/></div>
                <div className="column"><Backup lifecycle={lifecycle} service={service}/></div>
                <div className="column"><Links/></div>
                <div className="column"><SampleProviders/></div>
                <div className="column"><Contributors/></div>
                <div className="column"><Sponsors/></div>
            </div>
            <IntroTiles/>
        </div>
    </div>
)