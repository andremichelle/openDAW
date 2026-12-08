import css from "./OpenDrumEditor.sass?inline"
import {EmptyExec, Func, int, Option, Terminable} from "@opendaw/lib-std"
import {createElement} from "@opendaw/lib-jsx"
import {deferNextFrame, Events, Html} from "@opendaw/lib-dom"
import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {DefaultFactory} from "@opendaw/plugin-ui"
import {OpenDrumSynth} from "./OpenDrumSynth"
import {OpenDrumDisplay} from "./OpenDrumDisplay"

const className = Html.adoptStyleSheet(css, "OpenDrumEditor")

// the device's playheads, a second per sounding hit
const PositionsKey = 1001
const Rows = 4

export namespace OpenDrumEditor {
    // a titled group of controls, one column of at most four parameters per entry in `columns`
    export type Section = {
        readonly title: string
        readonly color: string
        readonly columns: ReadonlyArray<ReadonlyArray<string>>
    }

    export type Value = Func<string, number>

    export type Construct = {
        readonly engine: OpenDrumSynth.Engine
        readonly contour?: Func<Value, OpenDrumSynth.Contour>
        readonly sections: ReadonlyArray<Section>
    }

    // an openDrum instrument's controls: the hit's picture, which plays the hit when pressed, and its sections
    export const create = (context: PluginEditorContext, {engine, contour, sections}: Construct): HTMLElement => {
        const {lifecycle, parameters, ui, project, theme} = context
        const factory = DefaultFactory.of(context)
        // "Noise Decay" shows as "Decay" under NOISE
        const shortName = (name: string, title: string): string =>
            name.toLowerCase().startsWith(`${title.toLowerCase()} `) ? name.slice(title.length + 1) : name
        const controlOf = (parameter: PluginEditorContext.Parameter<number>, title: string, column: int, row: int) => (
            <div className={Html.buildClassList("control", `column-${column}`, `row-${row}`)}>
                <h3>{shortName(parameter.name, title)}</h3>
                {factory.parameterLabel(parameter)}
            </div>
        )
        const groups: Array<Element> = []
        const all: Array<PluginEditorContext.Parameter<number>> = []
        const keys: Map<PluginEditorContext.Parameter<number>, int> = new Map()
        const columnCount = sections.reduce((column, {title, color, columns}) => {
            groups.push(<section className={`from-${column} span-${columns.length} color-${color}`}/>)
            groups.push(<h3 className={`head from-${column} span-${columns.length} color-${color}`}>{title}</h3>)
            columns.forEach((names, offset) => names.slice(0, Rows).forEach((name, row) => {
                const parameter = parameters.number(name)
                all.push(parameter)
                keys.set(parameter, parameters.key(name))
                groups.push(controlOf(parameter, title, column + offset, row))
            }))
            return column + columns.length
        }, 0)
        const now: Value = name => parameters.number(name).getControlledValue()
        const ordered = [...all].sort((first, second) => (keys.get(first) ?? 0) - (keys.get(second) ?? 0))
        const tempo = OpenDrumSynth.followsTempo(engine)
        const state: {
            picture: Option<OpenDrumSynth.Picture>, positions: Float32Array, showing: boolean,
            renderer: Option<Promise<OpenDrumSynth.Renderer>>, rendering: boolean, outdated: boolean,
            requested: string, retried: boolean, stale: boolean
        } = {
            picture: Option.None, positions: new Float32Array([-1]), showing: false, renderer: Option.None,
            rendering: false, outdated: false, requested: "", retried: false, stale: false
        }
        const display = factory.canvas(({context: graphics, width, height, devicePixelRatio}) => {
            graphics.clearRect(0, 0, width, height)
            state.picture.ifSome(current =>
                OpenDrumDisplay.paint(graphics, width, height, devicePixelRatio, current, state.positions, theme))
        })
        const canvas = display.element
        const request = (): OpenDrumSynth.Request =>
            ({engine, values: ordered.map(parameter => parameter.getControlledValue()),
                bpm: tempo ? project.tempoAt(project.position.getValue()) : 120,
                contour: Option.wrap(contour).map(follow => follow(now))})
        const closing = new AbortController()
        const obtain = (): Promise<OpenDrumSynth.Renderer> => {
            if (state.renderer.isEmpty()) {
                const started = OpenDrumSynth.start(context)
                started.catch(() => state.renderer = Option.None)
                state.renderer = Option.wrap(started)
            }
            return state.renderer.unwrap("renderer")
        }
        const update = (): void => {
            if (state.stale) {return}
            if (state.rendering) {
                state.outdated = true
                return
            }
            const next = request()
            const key = OpenDrumSynth.keyOf(next)
            if (key === state.requested) {return}
            state.requested = key
            state.rendering = true
            state.outdated = false
            obtain()
                .then(loaded => loaded.picture(next, closing.signal))
                .then(result => {
                    state.retried = false
                    state.picture = Option.wrap(result)
                    display.update()
                }, (error: unknown) => {
                    state.requested = ""
                    if (closing.signal.aborted) {return}
                    if (error instanceof Error && error.message === OpenDrumSynth.OutOfDate) {
                        state.stale = true
                        console.warn(`openDrum display: ${OpenDrumSynth.OutOfDate}`)
                        return
                    }
                    console.debug("openDrum display", error)
                    state.renderer.ifSome(started => started.then(loaded => loaded.terminate(), EmptyExec))
                    state.renderer = Option.None
                    if (!state.retried) {
                        state.retried = true
                        state.outdated = true
                    }
                })
                .finally(() => {
                    state.rendering = false
                    if (state.outdated && !closing.signal.aborted) {scheduled.request()}
                })
        }
        const scheduled = lifecycle.own(deferNextFrame(update))
        all.forEach(parameter => lifecycle.own(parameter.subscribe(scheduled.request)))
        if (tempo) {
            lifecycle.own(project.subscribeToTempo(scheduled.request))
            lifecycle.own(project.position.subscribe(scheduled.request))
        }
        lifecycle.own(project.floats(PositionsKey, values => {
            const sounding = values[0] >= 0.0
            if (!sounding && !state.showing) {return}
            state.showing = sounding
            state.positions = values
            display.update()
        }))
        const audition: { playing: Terminable } = {playing: Terminable.Empty}
        const release = (): void => {
            audition.playing.terminate()
            audition.playing = Terminable.Empty
        }
        lifecycle.ownAll(
            Terminable.create(release),
            Events.subscribe(canvas, "pointerdown", (event: PointerEvent) => {
                canvas.setPointerCapture(event.pointerId)
                release()
                audition.playing = project.audition(project.padKey().unwrapOrElse(60), 1.0)
            }),
            Events.subscribe(canvas, "pointerup", release),
            Events.subscribe(canvas, "lostpointercapture", release),
            ui.tooltip(canvas, () => "Press to play the hit"))
        lifecycle.own({
            terminate: () => {
                closing.abort()
                state.renderer.ifSome(started => started.then(loaded => loaded.terminate(), EmptyExec))
            }
        })
        update()
        const element: HTMLElement = (
            <div className={className}>
                <header>{canvas}</header>
                {groups}
            </div>
        )
        element.style.setProperty("--columns", String(columnCount))
        return element
    }
}
