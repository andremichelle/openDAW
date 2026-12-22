import css from "./TutorialsList.sass?inline"
import {Html} from "@opendaw/lib-dom"
import {Await, createElement, replaceChildren, RouteLocation} from "@opendaw/lib-jsx"
import {Lifecycle, Terminator} from "@opendaw/lib-std"
import {StudioService} from "@/service/StudioService"
import {ThreeDots} from "@/ui/spinner/ThreeDots"
import {installScrollbars} from "@/ui/components/Scrollbars"
import {ScrollFade} from "@/ui/components/ScrollFade"
import {LoopPreview} from "@/ui/dashboard/LoopPreview"
import {TutorialEntry} from "@/ui/dashboard/TutorialEntry"
import {CommunityConnection} from "@/community/CommunityConnection"
import {CommunityTutorialAPI} from "@/community/CommunityTutorialAPI"
import {TutorialDuration} from "@/tutorial/TutorialDuration"
import {TutorialFile} from "@/tutorial/TutorialFile"
import {Tutorials} from "@/tutorial/Tutorials"

const className = Html.adoptStyleSheet(css, "TutorialsList")

type Construct = {
    lifecycle: Lifecycle
    service: StudioService
}

export const TutorialsList = ({lifecycle, service}: Construct) => {
    const preview = lifecycle.own(new LoopPreview(service.audioContext))
    lifecycle.own(service.engine.isPlaying.subscribe(owner => {if (owner.getValue()) {preview.stop()}}))
    const start = (slug: string): void => {
        preview.stop()
        RouteLocation.get().navigateTo(Tutorials.pathOf(slug))
    }
    const builtIn: HTMLElement = (
        <Await factory={() => Promise.all([...Tutorials.BuiltIn].map(async ([slug, load]) =>
            ({slug, tutorial: TutorialFile.parse((await load()).default)})))}
               loading={() => null}
               failure={({reason}) => <div className="failure">{reason}</div>}
               success={tutorials => tutorials.map(({slug, tutorial}) => (
                   <TutorialEntry lifecycle={lifecycle} preview={preview} name={tutorial.name} author="openDAW"
                                  description={tutorial.name} parts={tutorial.chapters.length}
                                  minutes={TutorialDuration.minutesOf(tutorial)} start={() => start(slug)}/>
               ))}/>
    )
    const community: HTMLElement = <div className="community"/>
    const entries = lifecycle.own(new Terminator())
    lifecycle.own(CommunityConnection.current.catchupAndSubscribe(owner => {
        const connection = owner.unwrapOrNull()
        const api = CommunityTutorialAPI.get()
        preview.stop()
        entries.terminate()
        replaceChildren(community, (
            <Await factory={() => api.list(connection)}
                   loading={() => <div>{ThreeDots()}</div>}
                   failure={({retry}) => (
                       <div className="failure" onclick={retry}>The community could not be reached. Click to retry.</div>
                   )}
                   success={tutorials => tutorials.toSorted((left, right) => right.modified - left.modified).map(entry => (
                       <TutorialEntry lifecycle={entries} preview={preview} name={entry.name}
                                      author={entry.author.displayName} description={entry.description}
                                      parts={entry.parts} minutes={entry.minutes} start={() => start(entry.uuid)}
                                      loadPreview={() => api.preview(entry, connection)}/>
                   ))}/>
        ))
    }))
    return (
        <div className={className} onInit={element => ScrollFade.install(lifecycle, element)}
             onConnect={element => lifecycle.own(installScrollbars(element))}>
            {builtIn}
            {community}
        </div>
    )
}
