import css from "./ProjectBrowser.sass?inline"
import {StudioService} from "@/service/StudioService"
import {
    DefaultObservableValue,
    Lifecycle,
    Procedure,
    RuntimeSignal,
    StringComparator,
    TimeSpan,
    UUID
} from "@opendaw/lib-std"
import {Icon} from "@/ui/components/Icon"
import {IconSymbol} from "@opendaw/studio-enums"
import {Dialogs} from "@/ui/components/dialogs"
import {Await, createElement, DomElement, Frag, Group, replaceChildren} from "@opendaw/lib-jsx"
import {Html} from "@opendaw/lib-dom"
import {ProjectMeta, ProjectSignals, TemplateStorage} from "@opendaw/studio-core"
import {SearchInput} from "@/ui/components/SearchInput"
import {ThreeDots} from "@/ui/spinner/ThreeDots"
import {installScrollbars} from "@/ui/components/Scrollbars"
import {CommunityConnection} from "@/community/CommunityConnection"
import {CommunityLink} from "@/community/CommunityLink"
import {CommunityTemplateAPI} from "@/community/CommunityTemplateAPI"
import {CommunityTemplateIndex} from "@/community/CommunityTemplateIndex"

const className = Html.adoptStyleSheet(css, "TemplateBrowser")

type Construct = {
    service: StudioService
    lifecycle: Lifecycle
    select: Procedure<[UUID.Bytes, ProjectMeta]>
    // a template from the openDAW Community (shown while this studio is connected)
    selectCommunity: Procedure<[CommunityTemplateIndex.Entry, CommunityLink.Connection]>
}

// The templates members shared on the openDAW Community, below this browser's own (the community's
// plans/23-project-templates.md, founder 2026-12-11), while this studio is connected; following a connect or
// disconnect at once
const CommunityTemplates = ({lifecycle, filter, now, select}: {
    lifecycle: Lifecycle, filter: DefaultObservableValue<string>, now: number,
    select: Procedure<[CommunityTemplateIndex.Entry, CommunityLink.Connection]>
}) => {
    const holder: HTMLElement = <div className="community"/>
    lifecycle.own(CommunityConnection.current.catchupAndSubscribe(option => {
        replaceChildren(holder)
        option.ifSome(connection => replaceChildren(holder, (
            <Await factory={() => CommunityTemplateAPI.get().list(connection)}
                   loading={() => (<div className="loader"><ThreeDots/></div>)}
                   failure={({retry}) => (<div className="error" onclick={retry}>The community could not be reached</div>)}
                   success={templates => templates.length === 0 ? <Frag/> : (
                       <Frag>
                           <div className="section">On the openDAW Community</div>
                           {templates.toSorted((a, b) => b.modified - a.modified).map(entry => (
                               <Group onInit={element => filter.catchupAndSubscribe(owner => {
                                   const query = owner.getValue().toLowerCase()
                                   element.classList.toggle("hidden", !entry.name.toLowerCase().includes(query)
                                       && !entry.author.displayName.toLowerCase().includes(query))
                               })}>
                                   <div className="labels" onclick={() => select([entry, connection])}>
                                       <div className="name">{entry.name} <span className="author">by {entry.author.displayName}</span></div>
                                       <div className="time">{TimeSpan.millis(entry.modified - now).toUnitString()}</div>
                                   </div>
                                   <div/>
                               </Group>
                           ))}
                       </Frag>
                   )}/>
        )))
    }))
    return holder
}

export const TemplateBrowser = ({service, lifecycle, select, selectCommunity}: Construct) => {
    const now = new Date().getTime()
    const filter = new DefaultObservableValue("")
    return (
        <div className={className}>
            <div className="filter">
                <SearchInput lifecycle={lifecycle} model={filter} style={{gridColumn: "1 / -1"}}/>
            </div>
            <header>
                <div className="name">Name</div>
                <div className="time">Modified</div>
                <div/>
            </header>
            <Await factory={() => TemplateStorage.listTemplates()}
                   loading={() => (<div className="loader"><ThreeDots/></div>)}
                   failure={({reason, retry}) => (
                       <div className="error" onclick={retry}>
                           {reason instanceof DOMException ? reason.name : String(reason)}
                       </div>
                   )}
                   repeat={exec => lifecycle.own(RuntimeSignal
                       .subscribe(signal => signal === ProjectSignals.StorageUpdated && exec()))}
                   success={templates => (
                       <Frag>
                           <div className="content">
                               <div className="list"
                                    onConnect={list => lifecycle.own(installScrollbars(list))}>
                                   {templates
                                       .toSorted((a, b) => -StringComparator(a.meta.modified, b.meta.modified))
                                       .map(({uuid, meta}) => {
                                           const icon: DomElement = <Icon symbol={IconSymbol.Delete}
                                                                          className="delete-icon"/>
                                           const timeString = TimeSpan.millis(new Date(meta.modified).getTime() - now)
                                               .toUnitString()
                                           const row: HTMLElement = (
                                               <Group onInit={element => filter.catchupAndSubscribe(owner => {
                                                   element.classList.toggle("hidden", !meta.name
                                                       .toLowerCase()
                                                       .includes(owner.getValue().toLowerCase()))
                                               })}>
                                                   <div className="labels" onclick={() => select([uuid, meta])}>
                                                       <div className="name">{meta.name}</div>
                                                       <div className="time">{timeString}</div>
                                                   </div>
                                                   {icon}
                                               </Group>
                                           )
                                           icon.onclick = (event) => {
                                               event.stopPropagation()
                                               Dialogs.approve({
                                                   headline: "Delete Template?",
                                                   message: `Delete "${meta.name}"? This cannot be undone.`
                                               }).then(approved => {
                                                   if (approved) {
                                                       service.deleteTemplate(uuid).then(() => row.remove())
                                                   }
                                               })
                                           }
                                           return row
                                       })}
                                   <CommunityTemplates lifecycle={lifecycle} filter={filter} now={now}
                                                       select={selectCommunity}/>
                               </div>
                           </div>
                       </Frag>
                   )}/>
        </div>
    )
}
