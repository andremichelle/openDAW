import css from "./ProjectBrowser.sass?inline"
import {StudioService} from "@/service/StudioService"
import {
    DefaultObservableValue,
    EmptyProcedure,
    Lifecycle,
    Procedure,
    RuntimeSignal,
    StringComparator,
    Terminator,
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
import {ResourceFolderItem} from "@/ui/browse/ResourceFolderItem"
import {AssetLocation} from "@/ui/browse/AssetLocation"
import {RadioGroup} from "@opendaw/plugin-ui"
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
// plans/23-project-templates.md, founder 2026-12-11), while this studio is connected: a folder per member (@handle),
// as the community's samples lie in the sample browser, each holding that member's templates; following a connect or
// disconnect at once. Which folders are open is kept while the studio runs.
const openFolders = new Set<string>()

// which location the browser shows, kept while the studio runs (Local or Community)
const location = new DefaultObservableValue<AssetLocation>(AssetLocation.Local)

const CommunityTemplates = ({lifecycle, filter, now, select}: {
    lifecycle: Lifecycle, filter: DefaultObservableValue<string>, now: number,
    select: Procedure<[CommunityTemplateIndex.Entry, CommunityLink.Connection]>
}) => {
    const holder: HTMLElement = <div className="community"/>
    const byAuthor = (templates: ReadonlyArray<CommunityTemplateIndex.Entry>) => {
        const groups = new Map<string, Array<CommunityTemplateIndex.Entry>>()
        templates.forEach(entry => groups.set(entry.author.handle, [...(groups.get(entry.author.handle) ?? []), entry]))
        return [...groups].toSorted(([a], [b]) => StringComparator(a.toLowerCase(), b.toLowerCase()))
    }
    lifecycle.own(CommunityConnection.current.catchupAndSubscribe(option => {
        replaceChildren(holder)
        option.ifSome(connection => replaceChildren(holder, (
            <Await factory={() => CommunityTemplateAPI.get().list(connection)}
                   loading={() => (<div className="loader"><ThreeDots/></div>)}
                   failure={({retry}) => (<div className="error" onclick={retry}>The community could not be reached</div>)}
                   success={templates => templates.length === 0
                       ? <div className="empty">No templates on the openDAW community yet.</div> : (
                       <Frag>
                           {byAuthor(templates).map(([handle, entries]) => ResourceFolderItem({
                               label: `@${handle}`,
                               count: entries.length,
                               depth: 0,
                               expandKey: `community:${handle}`,
                               expandedKeys: openFolders,
                               install: EmptyProcedure,
                               entries: entries.toSorted((a, b) => b.modified - a.modified).map(entry => (
                                   <Group onInit={element => filter.catchupAndSubscribe(owner => {
                                       const query = owner.getValue().toLowerCase()
                                       element.classList.toggle("hidden", !entry.name.toLowerCase().includes(query)
                                           && !handle.toLowerCase().includes(query))
                                   })}>
                                       <div className="labels" onclick={() => select([entry, connection])}>
                                           <div className="name">{entry.name}</div>
                                           <div className="time">{TimeSpan.millis(entry.modified - now).toUnitString()}</div>
                                       </div>
                                       <div/>
                                   </Group>
                               ))
                           }))}
                       </Frag>
                   )}/>
        )))
    }))
    return holder
}

export const TemplateBrowser = ({service, lifecycle, select, selectCommunity}: Construct) => {
    const now = new Date().getTime()
    const filter = new DefaultObservableValue("")
    // this computer's templates, as before
    const localList = (): HTMLElement => (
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
                               <div className="list templates"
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
                               </div>
                           </div>
                       </Frag>
                   )}/>
    )
    // the community's, a folder per member (only while connected)
    const communityList = (): HTMLElement => (
        <div className="content">
            <div className="list" onConnect={list => lifecycle.own(installScrollbars(list))}>
                <CommunityTemplates lifecycle={lifecycle} filter={filter} now={now} select={selectCommunity}/>
            </div>
        </div>
    )
    // Local and Community, as the sample browser's locations (founder, 2026-12-11), Community only while connected
    const listing: HTMLElement = <div className="listing"/>
    const locationsLifeSpan = lifecycle.own(new Terminator())
    const locations: HTMLElement = <div className="locations"/>
    const render = () => replaceChildren(listing,
        location.getValue() === AssetLocation.Community ? communityList() : localList())
    lifecycle.own(CommunityConnection.current.catchupAndSubscribe(connection => {
        if (connection.isEmpty() && location.getValue() === AssetLocation.Community) {location.setValue(AssetLocation.Local)}
        locationsLifeSpan.terminate()
        replaceChildren(locations, (
            <RadioGroup lifecycle={locationsLifeSpan} model={location} elements={[
                {value: AssetLocation.Local, element: <Icon symbol={IconSymbol.UserFolder}/>, tooltip: "Templates on this computer"},
                ...(connection.nonEmpty() ? [{
                    value: AssetLocation.Community, element: <Icon symbol={IconSymbol.CommunityFolder}/>,
                    tooltip: "Templates shared on the openDAW community"
                }] : [])
            ]} appearance={{framed: true, landscape: true}}/>
        ))
    }))
    lifecycle.own(location.subscribe(render))
    render()
    return (
        <div className={className}>
            <div className="filter">
                {locations}
                <SearchInput lifecycle={lifecycle} model={filter} style={{gridColumn: "1 / -1"}}/>
            </div>
            <header>
                <div className="name">Name</div>
                <div className="time">Modified</div>
                <div/>
            </header>
            {listing}
        </div>
    )
}
