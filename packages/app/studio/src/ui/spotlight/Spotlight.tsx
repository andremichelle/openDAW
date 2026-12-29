import css from "./Spotlight.sass?inline"
import {
    DefaultObservableValue,
    int,
    MutableObservableOption,
    MutableObservableValue,
    Option,
    Point,
    Terminable,
    Terminator
} from "@opendaw/lib-std"
import {createElement, replaceChildren} from "@opendaw/lib-jsx"
import {Dragging, Events, Html} from "@opendaw/lib-dom"
import {IconSymbol} from "@opendaw/studio-enums"
import type {StudioService} from "@/service/StudioService"
import {Icon} from "@/ui/components/Icon"
import {Surface} from "@/ui/surface/Surface"
import {openManual} from "@/ui/manuals"
import {CommunityConnection} from "@/community/CommunityConnection"
import {CommunityScriptAPI} from "@/community/CommunityScriptAPI"
import {CommunityScriptIndex} from "@/community/CommunityScriptIndex"
import {SpotlightVerbDefinition, SpotlightVerbs} from "@/ui/spotlight/SpotlightVerbs"
import {SpotlightEntry} from "@/ui/spotlight/SpotlightEntry"
import {SpotlightCreateEntries} from "@/ui/spotlight/SpotlightCreateEntries"
import {SpotlightStudioEntries} from "@/ui/spotlight/SpotlightStudioEntries"
import {SpotlightUsage} from "@/ui/spotlight/SpotlightUsage"
import {SpotlightCreate} from "@/ui/spotlight/SpotlightCreate"
import {SpotlightSample, SpotlightSampleEntries} from "@/ui/spotlight/SpotlightSampleEntries"
import {SpotlightSampleFilter} from "@/ui/spotlight/SpotlightSampleFilter"

const className = Html.adoptStyleSheet(css, "Spotlight")

const MAX_RESULTS = 100

export class Spotlight {
    readonly #service: StudioService
    readonly #isOpen: DefaultObservableValue<boolean>

    #position: Option<Point> = Option.None
    #session: Option<Terminator> = Option.None

    constructor(service: StudioService) {
        this.#service = service
        this.#isOpen = new DefaultObservableValue<boolean>(false)
        this.#isOpen.subscribe(owner => {
            if (owner.getValue()) {
                if (this.#session.isEmpty()) {this.#open()}
            } else {
                this.#session.ifSome(session => session.terminate())
            }
        })
    }

    get isOpen(): MutableObservableValue<boolean> {return this.#isOpen}

    toggle(): void {this.#isOpen.setValue(!this.#isOpen.getValue())}

    #open(): void {
        const service = this.#service
        const {presets, hasProfile} = service
        const surface = Surface.get()
        const position = this.#position.unwrapOrElse(() => Point.create(surface.width / 2, surface.height / 3))
        this.#position = Option.wrap(position)
        const lifecycle = new Terminator()
        this.#session = Option.wrap(lifecycle)
        const scripts = lifecycle.own(new DefaultObservableValue<ReadonlyArray<CommunityScriptIndex.Entry>>([]))
        const wclaps = lifecycle.own(new DefaultObservableValue<ReadonlyArray<SpotlightCreate.Wclap>>([]))
        const samples = lifecycle.own(new DefaultObservableValue<ReadonlyArray<SpotlightSample>>([]))
        const entries = lifecycle.own(new DefaultObservableValue<ReadonlyArray<SpotlightEntry>>([]))
        const selected = lifecycle.own(new DefaultObservableValue<int>(0))
        const results = lifecycle.own(new DefaultObservableValue<ReadonlyArray<SpotlightEntry>>([]))
        const scope = lifecycle.own(new MutableObservableOption<string>())
        const pinned = lifecycle.own(new MutableObservableOption<SpotlightVerbDefinition>())
        const outerQuery = lifecycle.own(new DefaultObservableValue<string>(""))
        const input: HTMLInputElement = <input type="text"/>
        const verbIcon: HTMLElement = <div className="verb"/>
        const scopeChip: HTMLElement = <div className="scope"/>
        const list: HTMLElement = <div className="results"/>
        const help: HTMLElement = <footer/>
        const element: HTMLElement = (
            <div className={className} tabindex={-1}>
                <header>{verbIcon}{scopeChip}{input}</header>
                {list}
                {help}
            </div>
        )
        const close = () => lifecycle.terminate()
        const queryText = (): string => pinned.match({none: () => input.value, some: ({symbol}) => symbol + input.value})
        const pinVerb = () => {
            if (scope.nonEmpty() || pinned.nonEmpty()) {return}
            SpotlightVerbs.lead(input.value).ifSome(({verb, rest}) => {
                pinned.wrap(verb)
                input.value = rest
            })
        }
        const browsable = (entry: SpotlightEntry): boolean => entry.children.length > 0 && entry.disabled.isEmpty()
        const selectedEntry = (): Option<SpotlightEntry> => Option.wrap(results.getValue().at(selected.getValue()))
        const scopeEntry = (): Option<SpotlightEntry> =>
            scope.flatMap(label => Option.wrap(entries.getValue().find(entry => entry.label === label)))
        const runSelected = () => selectedEntry().ifSome(entry => {
            if (entry.disabled.nonEmpty()) {return}
            close()
            SpotlightUsage.record(entry)
            entry.run()
        })
        const enterScope = () => selectedEntry().ifSome(entry => {
            if (!browsable(entry)) {return}
            outerQuery.setValue(input.value)
            scope.wrap(entry.label)
            input.value = ""
            render()
            input.focus()
        })
        const leaveScope = () => scope.ifSome(label => {
            scope.clear()
            input.value = outerQuery.getValue()
            render()
            const index = results.getValue().findIndex(entry => entry.label === label)
            if (index >= 0) {selected.setValue(index)}
        })
        const renderHeader = () => {
            const {verb} = SpotlightVerbs.parse(queryText())
            verb.ifSome(({icon, word}) => replaceChildren(verbIcon, <Icon symbol={icon}/>, <span>{word}</span>))
            scopeEntry().match({
                none: () => {
                    verbIcon.classList.toggle("hidden", verb.isEmpty())
                    scopeChip.classList.add("hidden")
                    input.placeholder = "Type a device, preset, script, sample or place..."
                },
                some: parent => {
                    verbIcon.classList.add("hidden")
                    scopeChip.classList.remove("hidden")
                    replaceChildren(scopeChip, <Icon symbol={parent.icon}/>, <span>{parent.names[0]}</span>)
                    input.placeholder = `Filter ${parent.children.length} entries...`
                }
            })
        }
        const renderList = () => {
            const {verb, subject} = SpotlightVerbs.parse(queryText())
            const narrowed = verb.mapOr(({verb}) => verb === "sample", false)
                ? SpotlightSampleFilter.narrow(entries.getValue(), subject)
                : {entries: entries.getValue(), subject}
            const ranked = scopeEntry().match({
                none: () => narrowed.subject.length === 0
                    ? verb.mapOr(({verb}) => SpotlightEntry.frequent(narrowed.entries, verb, SpotlightUsage.count()), [])
                    : SpotlightEntry.rank(narrowed.entries, verb.map(({verb}) => verb), narrowed.subject),
                some: parent => SpotlightEntry.browse(parent.children, input.value)
            }).slice(0, MAX_RESULTS)
            const listing = scope.nonEmpty() || subject.length > 0 || verb.nonEmpty()
            results.setValue(ranked)
            selected.setValue(0)
            help.classList.toggle("hidden", listing)
            list.classList.toggle("hidden", !listing)
            replaceChildren(list, ranked.length === 0
                ? <div className="empty">{scope.nonEmpty() ? `No match for '${input.value.trim()}'`
                    : verb.match({
                        none: () => `Nothing found for '${subject}'`,
                        some: ({verb, word}) => verb === "create" || verb === "open" || verb === "goto" || verb === "sample"
                            ? `Nothing to ${word} for '${subject}'` : `'${word}' is not available yet`
                    })}</div>
                : ranked.map((entry, index) => (
                    <div className={Html.buildClassList("entry", entry.disabled.nonEmpty() && "disabled")}
                         onpointerenter={() => selected.setValue(index)}
                         onclick={() => {
                             selected.setValue(index)
                             runSelected()
                         }}>
                        <Icon symbol={entry.icon}/>
                        <span className="label">{entry.label}</span>
                        <span className="detail">{entry.disabled.unwrapOrElse(entry.detail)}</span>
                        {browsable(entry) && (
                            <span className="children"
                                  onclick={(event: MouseEvent) => {
                                      event.stopPropagation()
                                      selected.setValue(index)
                                      enterScope()
                                  }}>
                                {String(entry.children.length)}<Icon symbol={IconSymbol.ArrowRight}/>
                            </span>
                        )}
                    </div>
                )))
            renderSelection()
        }
        const render = () => {
            if (scope.nonEmpty() && scopeEntry().isEmpty()) {scope.clear()}
            pinVerb()
            renderHeader()
            renderList()
        }
        const renderSelection = () => {
            Array.from(list.children).forEach((child, index) =>
                child.classList.toggle("selected", index === selected.getValue()))
            list.children.item(selected.getValue())?.scrollIntoView({block: "nearest"})
        }
        const renderHelp = () => {
            const available = entries.getValue()
            replaceChildren(help,
                SpotlightVerbs.List
                    .filter(({verb}) => available.some(entry => entry.verb === verb))
                    .map(({symbol, word}) => <span><b>{symbol}</b> {word}</span>),
                <span className="manual" title="Open the Spotlight manual" onclick={() => {
                    close()
                    openManual("/manuals/spotlight")
                }}><Icon symbol={IconSymbol.Help}/></span>)
        }
        const refresh = () => {
            entries.setValue([...SpotlightStudioEntries.places(service), ...SpotlightStudioEntries.actions(service),
                ...SpotlightStudioEntries.opens(service),
                ...SpotlightCreateEntries.collect(service, scripts.getValue(), wclaps.getValue()),
                ...SpotlightSampleEntries.collect(service, samples.getValue())])
            renderHelp()
            render()
        }
        const caretAt = (position: int): boolean => input.selectionStart === position && input.selectionEnd === position
        const moveSelection = (delta: int) => {
            const count = results.getValue().length
            if (count > 0) {selected.setValue((selected.getValue() + delta + count) % count)}
        }
        const updatePosition = () => element.style.transform = `translate(${position.x}px, ${position.y}px)`
        updatePosition()
        lifecycle.ownAll(
            selected.subscribe(renderSelection),
            scripts.subscribe(refresh),
            wclaps.subscribe(refresh),
            samples.subscribe(refresh),
            presets.userIndex.subscribe(refresh),
            presets.cloudIndex.subscribe(refresh),
            presets.communityIndex.subscribe(refresh),
            hasProfile ? service.project.userEditingManager.audioUnit.catchupAndSubscribe(refresh) : Terminable.Empty,
            Dragging.attach(element, ({target, clientX, clientY}) => {
                if (target instanceof Element && target.closest("input, .results, .manual") !== null) {return Option.None}
                const {x, y} = position
                return Option.wrap({
                    update: (event: Dragging.Event) => {
                        position.x = x + event.clientX - clientX
                        position.y = y + event.clientY - clientY
                        updatePosition()
                    },
                    cancel: () => {
                        position.x = x
                        position.y = y
                        updatePosition()
                    },
                    finally: () => input.focus()
                })
            }),
            Events.subscribe(input, "input", render),
            Events.subscribe(input, "keydown", (event: KeyboardEvent) => {
                switch (event.code) {
                    case "ArrowDown":
                        event.preventDefault()
                        moveSelection(1)
                        break
                    case "ArrowUp":
                        event.preventDefault()
                        moveSelection(-1)
                        break
                    case "Enter":
                    case "NumpadEnter":
                        event.preventDefault()
                        runSelected()
                        break
                    case "ArrowRight":
                        if (caretAt(input.value.length)) {
                            event.preventDefault()
                            enterScope()
                        }
                        break
                    case "ArrowLeft":
                        if (scope.nonEmpty() && caretAt(0)) {
                            event.preventDefault()
                            leaveScope()
                        }
                        break
                    case "Backspace":
                        if (input.value.length > 0) {break}
                        if (scope.nonEmpty()) {
                            event.preventDefault()
                            leaveScope()
                        } else if (pinned.nonEmpty()) {
                            event.preventDefault()
                            pinned.clear()
                            render()
                        }
                        break
                    case "Escape":
                        event.preventDefault()
                        if (scope.nonEmpty()) {leaveScope()} else {close()}
                        break
                    case "Tab":
                        event.preventDefault()
                        if (scope.isEmpty()) {
                            SpotlightVerbs.parse(queryText()).completion.ifSome(completion => {
                                input.value = completion
                                render()
                            })
                        }
                        break
                }
            }),
            Events.subscribe(element, "focusout", (event: FocusEvent) => {
                const related = event.relatedTarget
                if (!(related instanceof Node) || !element.contains(related)) {close()}
            }),
            {
                terminate: () => {
                    this.#session = Option.None
                    this.#isOpen.setValue(false)
                    element.remove()
                }
            }
        )
        CommunityScriptAPI.get().list(CommunityConnection.current.unwrapOrNull()).then(list => {
            if (this.#session.contains(lifecycle)) {scripts.setValue(list)}
        })
        SpotlightCreate.wclaps().then(list => {
            if (this.#session.contains(lifecycle)) {wclaps.setValue(list)}
        })
        SpotlightSampleEntries.load().then(list => {
            if (this.#session.contains(lifecycle)) {samples.setValue(list)}
        })
        refresh()
        surface.flyout.appendChild(element)
        requestAnimationFrame(() => input.focus())
    }
}