import css from "./TutorialEntry.sass?inline"
import {Html} from "@opendaw/lib-dom"
import {createElement} from "@opendaw/lib-jsx"
import {Exec, int, Lifecycle, Provider} from "@opendaw/lib-std"
import {IconSymbol} from "@opendaw/studio-enums"
import {Icon} from "@/ui/components/Icon"
import {LoopPreview} from "@/ui/dashboard/LoopPreview"
import {TutorialDuration} from "@/tutorial/TutorialDuration"

const className = Html.adoptStyleSheet(css, "TutorialEntry")

type Construct = {
    lifecycle: Lifecycle
    preview: LoopPreview
    name: string
    author: string
    description: string
    parts: int
    minutes: int
    start: Exec
    loadPreview: Provider<Promise<ArrayBuffer>>
}

export const TutorialEntry = ({lifecycle, preview, name, author, description, parts, minutes, start, loadPreview}: Construct) => {
    const button: HTMLButtonElement = (
        <button className="play" title={`Play the end result of "${name}"`}
                onclick={(event: Event) => {
                    event.stopPropagation()
                    preview.toggle(button, loadPreview)
                }}>
            <Icon symbol={IconSymbol.Play} className="when-stopped"/>
            <Icon symbol={IconSymbol.Stop} className="when-playing"/>
        </button>
    )
    lifecycle.own(preview.playing.catchupAndSubscribe(owner => button.classList.toggle("playing", owner.contains(button))))
    return (
        <div className={className} title={description} onclick={start}>
            {button}
            <div className="meta">
                <div className="title">
                    <span className="name">{name}</span>
                    <span> by </span>
                    <span className="artist">{author}</span>
                </div>
                <div className="description">{description}</div>
            </div>
            <div className="extent">
                <div className="duration">{TutorialDuration.toString(minutes)}</div>
                <div className="parts">{parts === 1 ? "1 part" : `${parts} parts`}</div>
            </div>
        </div>
    )
}
