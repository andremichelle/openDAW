import css from "./CompositeEntryList.sass?inline"
import {clamp, Exec, Func, int, Lifecycle, Option, Optional, Subscription, Terminator} from "@opendaw/lib-std"
import {createElement} from "@opendaw/lib-jsx"
import {Events, Html} from "@opendaw/lib-dom"
import {installScrollbars} from "@/ui/components/Scrollbars"
import {installAutoScroll} from "@/ui/AutoScroll"
import {DragAndDrop} from "@/ui/DragAndDrop"
import {AnyDragData} from "@/ui/AnyDragData"

const className = Html.adoptStyleSheet(css, "CompositeEntryList")

const AutoScrollSpeed = 0.2 // of the pointer's depth into the 16 px edge zone, per frame

type Construct = {
    lifecycle: Lifecycle
    // Rebuilt on every collection change: each entry becomes its own row element (an AudioCompositeEntry). The
    // list hands over the rebuild lifecycle so a row's controls die when the list is rebuilt.
    rows: Func<Lifecycle, ReadonlyArray<Element>>
    // Subscribe to the entry collection; the list rebuilds on each change.
    watch: Func<Exec, Subscription>
    // The Add Effect footer, built by the owner (a menu button that also accepts a dropped effect). None for a
    // fixed split, which cannot gain branches. A stable element: it survives the row rebuilds.
    footer: Option<HTMLElement>
    // what may land between the rows: a new layer or a moved one, None for a fixed split
    gaps: Option<CompositeEntryList.Gaps>
}

export namespace CompositeEntryList {
    export type Gaps = {
        accepts(data: AnyDragData): boolean
        // a row keeps the drag where the pointer is (an instrument dropped onto a layer replaces it)
        claimed(event: DragEvent, data: AnyDragData, row: Optional<HTMLElement>): boolean
        // a drop at this gap changes nothing (a layer next to its own place)
        idle(data: AnyDragData, index: int): boolean
        drop(event: DragEvent, data: AnyDragData, index: int): void
    }
}

// The composite's entry list: it lays the rows out, shows an empty hint when there are none, and pins the Add
// Effect footer at the bottom. It is pure layout — a row's look and behaviour lives in the AudioCompositeEntry
// the owner builds.
export const CompositeEntryList = ({lifecycle, rows, watch, footer, gaps}: Construct) => {
    // The device panel's drag reads `data-composite-drop` to suppress its own insert marker over this list.
    const element: HTMLElement = <div className={className} data-composite-drop=""/>
    const scroll: HTMLElement = <div className="scroll" onConnect={host => lifecycle.own(installScrollbars(host))}/>
    // Keep a scrollable list's wheel to itself so the panel's own deltaX handler does not drift it sideways.
    lifecycle.own(Events.subscribe(scroll, "wheel", (event: WheelEvent) => {
        if (scroll.scrollHeight > scroll.clientHeight) {event.stopPropagation()}
    }, {passive: true}))
    // `--fade-bottom` (0..1) scales the bottom fade by how much remains scrollable, so it vanishes at the end.
    let fadeZone = 24
    let fade = 0
    const updateFade = () => {
        const below = scroll.scrollHeight - scroll.clientHeight - scroll.scrollTop
        const next = fadeZone <= 0 ? 0 : clamp(below / fadeZone, 0, 1)
        if (next === fade) {return}
        fade = next
        scroll.style.setProperty("--fade-bottom", `${fade}`)
    }
    lifecycle.ownAll(
        Events.subscribe(scroll, "scroll", updateFade, {passive: true}),
        Html.watchResize(scroll, () => {
            fadeZone = 1.5 * parseFloat(getComputedStyle(scroll).fontSize || "16")
            updateFade()
        })
    )
    const marker: HTMLElement = <div className="gap-marker hidden"/>
    // Chrome scrolls a scrollable box under a drag far too fast, so the list scrolls itself while a drag runs
    const owner = scroll.ownerDocument
    lifecycle.ownAll(
        installAutoScroll(scroll, (_deltaX, deltaY) => scroll.scrollTop += deltaY * AutoScrollSpeed,
            {padding: [16, 0, 16, 0], ignorePointerSelector: "*"}),
        Events.subscribe(owner, "dragstart", () => scroll.classList.add("dragging"), {capture: true}),
        Events.subscribe(owner, "dragend", () => scroll.classList.remove("dragging"), {capture: true}),
        Events.subscribe(owner, "drop", () => scroll.classList.remove("dragging"), {capture: true})
    )
    const rowLifecycle = lifecycle.own(new Terminator())
    const update = () => {
        marker.classList.add("hidden")
        rowLifecycle.terminate()
        Html.empty(scroll)
        const current = rows(rowLifecycle)
        element.classList.toggle("empty", current.length === 0)
        for (const row of current) {scroll.appendChild(row)}
        updateFade()
    }
    update()
    element.appendChild(scroll)
    element.appendChild(marker)
    footer.ifSome(node => element.appendChild(node))
    lifecycle.own(watch(update))
    gaps.ifSome(process => lifecycle.own(installGaps(element, scroll, marker, process)))
    return element
}

const rowsOf = (scroll: HTMLElement): ReadonlyArray<HTMLElement> =>
    Array.from(scroll.children).filter((child): child is HTMLElement =>
        child instanceof HTMLElement && child.hasAttribute("data-composite-row"))

// the gap below every row whose middle the pointer has passed, only among the rows in view
const gapAt = (clientY: number, scroll: HTMLElement): int => {
    const view = scroll.getBoundingClientRect()
    const y = clamp(clientY, view.top, view.bottom)
    return rowsOf(scroll).filter(row => {
        const rect = row.getBoundingClientRect()
        return (rect.top + rect.bottom) / 2 < y
    }).length
}

const placeMarker = (element: HTMLElement, scroll: HTMLElement, marker: HTMLElement, index: int): void => {
    const rows = rowsOf(scroll)
    const frame = element.getBoundingClientRect()
    const view = scroll.getBoundingClientRect()
    const y = rows.length === 0 ? view.top
        : index === 0 ? rows[0].getBoundingClientRect().top - 1
            : index === rows.length ? rows[index - 1].getBoundingClientRect().bottom + 1
                : (rows[index - 1].getBoundingClientRect().bottom + rows[index].getBoundingClientRect().top) / 2
    marker.style.setProperty("--gap-top", `${clamp(y, view.top - 1, view.bottom + 1) - frame.top - 1}px`)
    marker.style.setProperty("--gap-left", `${view.left - frame.left}px`)
    marker.style.setProperty("--gap-width", `${view.width}px`)
    marker.classList.remove("hidden")
}

// an effect over a row's device line belongs to that line
const overLine = (event: DragEvent, scroll: HTMLElement, data: AnyDragData): boolean => {
    const target = event.target
    return (data.type === "audio-effect" || data.type === "midi-effect") && target instanceof Node
        && Array.from(scroll.querySelectorAll("[data-device-line]")).some(line => line.contains(target))
}

const rowUnder = (event: DragEvent, scroll: HTMLElement): Optional<HTMLElement> => {
    const target = event.target
    return target instanceof Node ? rowsOf(scroll).find(row => row.contains(target)) : undefined
}

const installGaps = (element: HTMLElement, scroll: HTMLElement, marker: HTMLElement,
                     gaps: CompositeEntryList.Gaps) => {
    const hide = () => marker.classList.add("hidden")
    const takes = (event: DragEvent, data: AnyDragData): boolean =>
        gaps.accepts(data) && !overLine(event, scroll, data) && !gaps.claimed(event, data, rowUnder(event, scroll))
    return DragAndDrop.installTarget(element, {
        drag: (event: DragEvent, data: AnyDragData): boolean => {
            const index = gapAt(event.clientY, scroll)
            if (!takes(event, data) || gaps.idle(data, index)) {
                hide()
                return false
            }
            placeMarker(element, scroll, marker, index)
            return true
        },
        drop: (event: DragEvent, data: AnyDragData): void => {
            hide()
            const index = gapAt(event.clientY, scroll)
            if (takes(event, data) && !gaps.idle(data, index)) {gaps.drop(event, data, index)}
        },
        enter: () => {},
        leave: hide
    })
}
