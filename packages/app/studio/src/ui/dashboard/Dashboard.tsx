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
import {CommunityPanel} from "@/ui/dashboard/CommunityPanel"

const className = Html.adoptStyleSheet(css, "Dashboard")

type Construct = {
    lifecycle: Lifecycle
    service: StudioService
}

export const Dashboard = ({lifecycle, service}: Construct) => (
    <div className={className}>
        <div className="scroll" onInit={scroll => ScrollFade.install(lifecycle, scroll)}>
            <div className="intro">
                <header className="hero">
                    <h1>openDAW</h1>
                    <div className="tagline">Create Music Online</div>
                </header>
                <ActionButtons lifecycle={lifecycle} service={service}/>
            </div>
            {/* Your work and the Community side by side, the same in priority (opendaw-community plans/34, founder
                2026-12-15); the page goes on below them, so it invites scrolling */}
            <div className="main">
                <div className="panel">
                    <Resources lifecycle={lifecycle} service={service}/>
                </div>
                <div className="panel">
                    <CommunityPanel lifecycle={lifecycle} service={service}/>
                </div>
            </div>
            <IntroTiles/>
            <div className="rail">
                <div className="column">
                    <HelpFeedback/>
                    <Backup lifecycle={lifecycle} service={service}/>
                </div>
                <div className="column">
                    <Links/>
                    <SampleProviders/>
                </div>
                <div className="column">
                    <Sponsors/>
                    <Contributors/>
                </div>
            </div>
        </div>
    </div>
)