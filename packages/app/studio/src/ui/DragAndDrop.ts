import {
    Arrays,
    Client,
    InaccessibleProperty,
    int,
    isDefined,
    MutableObservableOption,
    Nullable,
    Option,
    Provider,
    Terminable,
    Terminator
} from "@opendaw/lib-std"
import {AnyDragData, DragFile} from "@/ui/AnyDragData"
import {Events} from "@opendaw/lib-dom"

export namespace DragAndDrop {
    let dragging: Option<AnyDragData> = Option.None
    // One drag at a time: document-level listeners that end it even when the source left the DOM meanwhile
    // (Chrome fires no dragend on a removed source, e.g. a device editor rebuilt by the hover switch).
    const session = new Terminator()

    const hasFiles = (event: DragEvent): boolean => {
        const type = event.dataTransfer?.types?.at(0)
        return type === "Files" || type === "application/x-moz-file"
    }

    const extractFiles = (event: DragEvent): ReadonlyArray<File> => {
        const dataTransfer = event.dataTransfer
        if (!isDefined(dataTransfer)) {return Arrays.empty()}
        if (hasFiles(event)) {
            return Array.from(dataTransfer.files)
        }
        return Arrays.empty()
    }

    // webkitGetAsEntry only answers during the drop event, the entries it returns stay readable afterwards
    const extractEntries = (event: DragEvent): ReadonlyArray<FileSystemEntry> => {
        const dataTransfer = event.dataTransfer
        if (!isDefined(dataTransfer) || !hasFiles(event)) {return Arrays.empty()}
        return Array.from(dataTransfer.items)
            .map(item => item.webkitGetAsEntry())
            .filter(isDefined)
    }

    const pendingFile = (): DragFile => ({
        type: "file",
        files: InaccessibleProperty("Cannot access files while dragging"),
        entries: InaccessibleProperty("Cannot access entries while dragging")
    })

    // A provider returning null VETOES the drag: no native drag starts (no ghost), no state is touched.
    export const installSource = (element: HTMLElement,
                                  provider: Provider<Nullable<AnyDragData>>,
                                  classReceiver?: Element,
                                  dragImage?: Provider<HTMLElement>): Terminable => {
        classReceiver ??= element
        element.draggable = true
        let activeImage: Nullable<HTMLElement> = null
        const end = () => {
            classReceiver.classList.remove("dragging")
            dragging = Option.None
            if (isDefined(activeImage)) {
                activeImage.remove()
                activeImage = null
            }
            session.terminate()
        }
        return Terminable.many(
            Events.subscribe(element, "dragend", end),
            Events.subscribe(element, "dragstart",
                (event: DragEvent) => {
                    const dataTransfer = event.dataTransfer
                    if (!isDefined(dataTransfer)) {return}
                    const data = provider()
                    if (!isDefined(data)) {
                        event.preventDefault()
                        return
                    }
                    dataTransfer.setData("application/json", "{custom: true}")
                    dataTransfer.effectAllowed = "copyMove"
                    classReceiver.classList.add("dragging")
                    dragging = Option.wrap(data)
                    const owner = element.ownerDocument
                    let begun = false // no pointer event reaches the page while a drag runs, so one after means it ended
                    session.terminate()
                    session.ownAll(
                        Events.subscribe(owner, "dragover", () => begun = true, {capture: true}),
                        Events.subscribe(owner, "dragend", end, {capture: true}),
                        Events.subscribe(owner, "drop", end),
                        Events.subscribe(owner, "pointermove", () => {if (begun) {end()}}, {capture: true}),
                        Events.subscribe(owner, "pointerdown", () => {if (begun) {end()}}, {capture: true})
                    )
                    if (isDefined(dragImage)) {
                        const ghost = dragImage()
                        ghost.style.position = "fixed"
                        ghost.style.top = "-9999px"
                        ghost.style.left = "-9999px"
                        ghost.style.pointerEvents = "none"
                        document.body.appendChild(ghost)
                        dataTransfer.setDragImage(ghost, 0, 0)
                        activeImage = ghost
                    }
                })
        )
    }

    export const current = (): Option<AnyDragData> => dragging

    // a drag that started in a plugin editor's frame: the studio's targets see `data` until the drag ends here
    export const begin = (data: AnyDragData): void => {
        dragging = Option.wrap(data)
        session.terminate()
        const end = () => {
            dragging = Option.None
            session.terminate()
        }
        let begun = false
        session.ownAll(
            Events.subscribe(document, "dragover", () => begun = true, {capture: true}),
            Events.subscribe(document, "dragend", end, {capture: true}),
            Events.subscribe(document, "drop", () => setTimeout(end)),
            Events.subscribe(document, "pointermove", () => {if (begun) {end()}}, {capture: true}),
            Events.subscribe(document, "pointerdown", end, {capture: true})
        )
    }

    export interface PointerDrag extends Terminable {
        over(at: Client): boolean
        away(): void
        drop(): void
    }

    // a drag by pointer events, which the browser sends no drag events for
    export const beginPointer = (owner: Document, data: AnyDragData): PointerDrag => {
        const target = new MutableObservableOption<Element>()
        const point: { at: Client } = {at: {clientX: 0, clientY: 0}}
        const dispatch = (type: string, element: Element): boolean => !element.dispatchEvent(new DragEvent(type, {
            clientX: point.at.clientX, clientY: point.at.clientY,
            bubbles: true, cancelable: true, composed: true, dataTransfer: new DataTransfer()
        }))
        const enter = (next: Option<Element>): void => {
            if (target.equals(next)) {return}
            const previous = target.unwrapOrNull()
            next.ifSome(element => {dispatch("dragenter", element)})
            target.wrapOption(next)
            if (isDefined(previous)) {dispatch("dragleave", previous)}
        }
        session.terminate()
        dragging = Option.wrap(data)
        return {
            over: (at: Client): boolean => {
                point.at = at
                enter(Option.wrap(owner.elementFromPoint(at.clientX, at.clientY)))
                return target.mapOr(element => dispatch("dragover", element), false)
            },
            away: () => enter(Option.None),
            drop: () => {
                target.ifSome(element => {dispatch("drop", element)})
                target.clear()
            },
            terminate: () => {
                enter(Option.None)
                dragging = Option.None
            }
        }
    }

    export const isCopy = (event: DragEvent, data: AnyDragData): boolean => event.altKey || data.copy === true

    export interface Process {
        drag(event: DragEvent, dragData: AnyDragData): boolean
        drop(event: DragEvent, dragData: AnyDragData): void
        enter(allowDrop: boolean): void
        leave(): void
    }

    export const installTarget = (element: HTMLElement, process: Process): Terminable => {
        let count: int = 0 | 0
        const installed = {alive: true}
        return Terminable.many(
            Events.subscribe(element, "dragenter", (event: DragEvent) => {
                if (count++ === 0) {
                    process.enter(dragging.match({
                        none: () => hasFiles(event) && process.drag(event, pendingFile()),
                        some: data => process.drag(event, data)
                    }))
                }
            }),
            Events.subscribe(element, "dragover", (event: DragEvent) => {
                const dataTransfer = event.dataTransfer
                if (!isDefined(dataTransfer)) {return}
                dragging.match({
                    none: () => {
                        if (hasFiles(event) && process.drag(event, pendingFile())) {
                            event.preventDefault()
                            dataTransfer.dropEffect = "copy"
                        }
                    },
                    some: data => {
                        if (process.drag(event, data)) {
                            event.preventDefault()
                            dataTransfer.dropEffect = isCopy(event, data) ? "copy" : "move"
                        }
                    }
                })
            }),
            Events.subscribe(element, "dragleave", (_event: DragEvent) => {
                if (--count === 0) {process.leave()}
            }),
            Events.subscribe(element, "drop", (event: DragEvent) => {
                dragging.match({
                    none: () => {
                        const files = extractFiles(event)
                        if (files.length === 0) {return}
                        const data: DragFile = {type: "file", files, entries: extractEntries(event)}
                        if (process.drag(event, data)) {
                            event.preventDefault()
                            process.drop(event, data)
                            dragging = Option.None
                        }
                    },
                    some: data => {
                        if (process.drag(event, data)) {
                            event.preventDefault()
                            process.drop(event, data)
                            dragging = Option.None
                        }
                    }
                })
                if (count > 0) {
                    process.leave()
                    count = 0
                }
            }),
            Events.subscribe(element, "dragend", (_event: DragEvent) => count = 0, {capture: true}),
            // a nested target may stop the drop from reaching this element, reset once the drop is dispatched
            Events.subscribe(element.ownerDocument, "drop", () => setTimeout(() => {
                if (installed.alive && count > 0) {
                    count = 0
                    process.leave()
                }
            }), {capture: true}),
            Terminable.create(() => installed.alive = false)
        )
    }

    // files dropped where no target accepts them must not open in the browser
    export const installFileGuard = (owner: Window): Terminable => Terminable.many(
        Events.subscribe(owner, "dragover", (event: DragEvent) => {
            const dataTransfer = event.dataTransfer
            if (!isDefined(dataTransfer) || event.defaultPrevented || !hasFiles(event)) {return}
            event.preventDefault()
            dataTransfer.dropEffect = "none"
        }),
        Events.subscribe(owner, "drop", (event: DragEvent) => {
            if (hasFiles(event)) {event.preventDefault()}
        })
    )

    export const findInsertLocation = ({clientX}: Client, parent: Element, limit?: [int, int]): [int, Nullable<Element>] => {
        const elements = Array.from(parent.querySelectorAll(":scope > [data-drag]"))
        const [minIndex, maxIndex] = limit ?? [0, elements.length]
        let index: int = minIndex
        while (true) {
            const child = elements[index] ?? null
            if (index >= maxIndex) {return [index, child]}
            // an editor loaded on demand sits in a wrapper without a box of its own (display: contents)
            const rect = (child.querySelector("[data-drag]") ?? child).getBoundingClientRect()
            const center = (rect.left + rect.right) / 2
            if (clientX < center) {return [index, child]}
            index++
        }
    }

    // The vertical sibling of `findInsertLocation`. Skips hidden entries (an empty, display-none container
    // would land at y 0 and shift every index) and sorts by the on-screen top edge, so it also serves
    // containers whose children are grid-placed (DOM order differs from display order).
    export const findInsertLocationVertical = ({clientY}: Client, parent: Element, limit?: [int, int]): [int, Nullable<Element>] => {
        const elements = Array.from(parent.querySelectorAll("[data-drag]"))
            .filter(candidate => candidate.getClientRects().length > 0)
            .toSorted((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top)
        const [minIndex, maxIndex] = limit ?? [0, elements.length]
        let index: int = minIndex
        while (true) {
            const child = elements[index] ?? null
            if (index >= maxIndex) {return [index, child]}
            const rect = child.getBoundingClientRect()
            const center = (rect.top + rect.bottom) / 2
            if (clientY < center) {return [index, child]}
            index++
        }
    }
}