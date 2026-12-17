import css from "./CommunityScriptBrowser.sass?inline"
import {
    DefaultObservableValue,
    isDefined,
    Lifecycle,
    MutableObservableOption,
    MutableObservableValue,
    Nullable,
    Observable,
    Procedure,
    RuntimeNotifier
} from "@opendaw/lib-std"
import {Html} from "@opendaw/lib-dom"
import {Promises} from "@opendaw/lib-runtime"
import {Await, createElement} from "@opendaw/lib-jsx"
import {SearchInput} from "@/ui/components/SearchInput"
import {installScrollbars} from "@/ui/components/Scrollbars"
import {ThreeDots} from "@/ui/spinner/ThreeDots"
import {CommunityLink} from "@/community/CommunityLink"
import {CommunityScriptAPI} from "@/community/CommunityScriptAPI"
import {CommunityScriptIndex} from "@/community/CommunityScriptIndex"

const className = Html.adoptStyleSheet(css, "CommunityScriptBrowser")

export type CommunityScriptPick = { readonly name: string, readonly source: string }

type Construct = {
    lifecycle: Lifecycle
    connection: Nullable<CommunityLink.Connection>
    kind: CommunityScriptIndex.Kind
    open: Procedure<CommunityScriptPick>
    nothingSelected: MutableObservableValue<boolean>
    openRequests: Observable<void>
}

type Entry = CommunityScriptIndex.Entry

const matches = (script: Entry, filter: string): boolean => {
    if (filter.length === 0) {return true}
    const words = filter.toLowerCase().split(/\s+/).filter(word => word.length > 0)
    const text = [script.name, script.description, script.author.displayName, script.author.handle].join(" ").toLowerCase()
    return words.every(word => text.includes(word))
}

const dateOf = (millis: number): string =>
    new Date(millis).toLocaleDateString(undefined, {year: "numeric", month: "short", day: "numeric"})

// The scripts published on the openDAW Community this studio is connected to, of the editor's kind
export const CommunityScriptBrowser = ({lifecycle, connection, kind, open, nothingSelected, openRequests}: Construct) => {
    const api = CommunityScriptAPI.get()
    const filter = lifecycle.own(new DefaultObservableValue(""))
    const selection = lifecycle.own(new MutableObservableOption<Entry>())
    const sources = new Map<number, Promise<string>>()
    const sourceOf = (entry: Entry): Promise<string> => {
        const cached = sources.get(entry.id)
        if (isDefined(cached)) {return cached}
        const loading = api.loadSource(entry, connection)
        loading.catch(() => sources.delete(entry.id))
        sources.set(entry.id, loading)
        return loading
    }
    const openEntry = async (entry: Entry): Promise<void> => {
        const {status, value, error} = await Promises.tryCatch(sourceOf(entry))
        if (status === "rejected") {
            RuntimeNotifier.notify({message: `Could not load '${entry.name}': ${String(error)}`, icon: "Warning"})
            return
        }
        open({name: entry.name, source: value})
    }
    const list: HTMLElement = <div className="list" onConnect={element => lifecycle.own(installScrollbars(element))}/>
    const description: HTMLElement = <div className="description">Select a script on the left.</div>
    const author: HTMLAnchorElement = <a className="author hidden" target="_blank" rel="noopener"/>
    const facts: HTMLElement = <div className="facts hidden"/>
    const page: HTMLAnchorElement = (
        <a className="page hidden" target="_blank" rel="noopener">Open on the openDAW Community</a>
    )
    const preview: HTMLImageElement = (
        <img className="preview hidden" alt=""
             onload={() => preview.style.width = `${preview.naturalWidth / 2}px`}/>
    )
    const detail: HTMLElement = (
        <div className="detail empty" onConnect={element => lifecycle.own(installScrollbars(element))}>
            {preview}
            {author}
            {facts}
            {description}
            {page}
        </div>
    )
    const showDetail = (entry: Entry): void => {
        detail.classList.remove("empty")
        preview.classList.toggle("hidden", entry.snapshot === null)
        if (entry.snapshot === null) {
            preview.removeAttribute("src")
        } else {
            preview.style.removeProperty("width")
            preview.src = entry.snapshot
        }
        author.textContent = `by ${entry.author.displayName}`
        author.href = entry.profile
        author.classList.remove("hidden")
        facts.textContent = `${entry.likeCount} ${entry.likeCount === 1 ? "like" : "likes"} · published ${dateOf(entry.published)}`
        facts.classList.remove("hidden")
        description.textContent = entry.description
        page.href = entry.page
        page.classList.remove("hidden")
    }
    const renderList = (scripts: ReadonlyArray<Entry>): void => {
        list.replaceChildren(...scripts.filter(script => matches(script, filter.getValue())).map(entry => {
            const row: HTMLElement = (
                <div className="entry"
                     onclick={() => selection.wrap(entry)}
                     ondblclick={() => openEntry(entry)}>
                    <span className="name">{entry.name}</span>
                    <span className="author">{entry.author.displayName}</span>
                    <span className="count">{String(entry.likeCount)}</span>
                    <span className="date">{dateOf(entry.published)}</span>
                </div>
            )
            row.classList.toggle("selected", selection.mapOr(selected => selected.id === entry.id, false))
            return row
        }))
    }
    return (
        <div className={className}>
            <Await factory={() => api.listFor(connection, kind)}
                   loading={() => (<div className="loader"><ThreeDots/></div>)}
                   failure={({reason, retry}) => (<div className="error" onclick={retry}>{String(reason)}</div>)}
                   success={scripts => {
                       lifecycle.ownAll(
                           filter.subscribe(() => renderList(scripts)),
                           selection.subscribe(option => {
                               option.ifSome(showDetail)
                               nothingSelected.setValue(option.isEmpty())
                               renderList(scripts)
                           }),
                           openRequests.subscribe(() => selection.ifSome(entry => openEntry(entry))))
                       renderList(scripts)
                       return (
                           <div className="content">
                               <SearchInput lifecycle={lifecycle} model={filter} placeholder="Search"/>
                               <div className="list-frame">
                                   <header>
                                       <span>Name</span>
                                       <span>Author</span>
                                       <span className="count">Likes</span>
                                       <span className="date">Published</span>
                                   </header>
                                   {list}
                               </div>
                               {detail}
                           </div>
                       )
                   }}/>
        </div>
    )
}
