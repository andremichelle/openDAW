import css from "./DemoProject.sass?inline"
import {Html} from "@opendaw/lib-dom"
import {createElement} from "@opendaw/lib-jsx"
import {Exec, Strings} from "@opendaw/lib-std"
import {CommunityDashboardAPI} from "@/community/CommunityDashboardAPI"

const className = Html.adoptStyleSheet(css, "DemoProject")

type Construct = {
    track: CommunityDashboardAPI.Track
    load: Exec
}

const durationOf = (seconds: number): string => {
    const total = Math.round(seconds)
    return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`
}

export const DemoProject = ({track, load}: Construct) => (
    <div className={className} onclick={load}>
        <img src={track.coverUrl ?? "./empty.svg"} alt="cover" crossOrigin="anonymous"/>
        <div className="meta">
            <div className="title">
                <span className="name">{track.title}</span>
                {Strings.nonEmpty(track.artist) && <span> by </span>}
                {Strings.nonEmpty(track.artist) && <span className="artist">{track.artist}</span>}
            </div>
            <div className="duration">{durationOf(track.durationSeconds)}</div>
        </div>
    </div>
)
