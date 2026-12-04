import css from "./SurgeonEditor.sass?inline"
import {
    Arrays, clamp, DefaultObservableValue, Exec, int, isDefined, isRecord, Maybe, Option, Procedure, UUID, ValueGuide
} from "@opendaw/lib-std"
import {createElement} from "@opendaw/lib-jsx"
import {AnimationFrame, Events, Html} from "@opendaw/lib-dom"
import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {DefaultFactory} from "@opendaw/plugin-ui"
import {Surgeon} from "./Surgeon"
import {SurgeonModel} from "./SurgeonModel"
import {SurgeonPatterns} from "./SurgeonPatterns"

const className = Html.adoptStyleSheet(css, "SurgeonEditor")

const NoSlot = -2
const LaneColors = ["blue", "green", "yellow", "orange"] as const
const ToneParams: ReadonlyArray<int> = [0, 1, 2, 3, 4, 5, 6, 7]
const ShapeParams: ReadonlyArray<int> = [8, 9, 10, 11, 12, 13, 14, 15]
const SoundSpecs: ReadonlyArray<Surgeon.Spec> = [...Surgeon.Sound, ...Surgeon.Amounts.flat()]
const PixelsPerStep = 6
// shared by every Surgeon editor: the tab survives a rebuilt editor
const selectedTab = new DefaultObservableValue<int>(0)
const PatternEntry = "surgeon-pattern"
// a copied pattern on the clipboard, its groove by uuid so it only returns into the same project
type CopiedPattern = { readonly pattern: SurgeonModel.Pattern, readonly groove: Maybe<string> }

// Surgeon's controls area: the pattern tiles, the loops display, the loops and the sound with its lane amounts
export default (context: PluginEditorContext): HTMLElement => {
    const {lifecycle, parameters, fields, ui, theme, project, boxes, clipboard, box} = context
    const factory = DefaultFactory.of(context)
    const {PatternCount, Off, LaneNames} = Surgeon
    const live = ({field}: Surgeon.Spec): PluginEditorContext.Parameter<number> => parameters.number(`live.${field}`)
    const slot = parameters.number("slot")
    const selectedPattern = fields.number("pattern")
    const grooveOf = (pattern: int) => fields.pointer(`patterns.${pattern}.groove`)
    // a recording writes the switch where the engine takes it over
    const patterns = new SurgeonPatterns(({field}) => fields.number(`live.${field}`), spec => live(spec).valueMapping,
        (pattern, {field}) => fields.number(`patterns.${pattern}.${field}`), selectedPattern,
        target => slot.setValueAt(target, project.nextBar()))
    const act = (action: Exec): void => context.edit(action)
    const select = (target: int): void => act(() => patterns.select(target))
    const rollSeed = (): int => Math.floor(Math.random() * 100_000)
    const dragging = (parameter: PluginEditorContext.Parameter<number>, guide?: ValueGuide.Options): HTMLElement =>
        factory.parameterLabel(parameter, {guide})
    const control = (caption: string, parameter: PluginEditorContext.Parameter<number>, place: string = "") => (
        <div className={Html.buildClassList("control", place)}>
            <h3>{caption}</h3>
            {dragging(parameter)}
        </div>
    )
    // a whole step every few pixels: the default track would pass several steps per pixel over 257 values
    const inline = (caption: string, parameter: PluginEditorContext.Parameter<number>, values: int) => (
        <div className="inline">
            <h3>{caption}</h3>
            {dragging(parameter, {trackLength: values * PixelsPerStep})}
        </div>
    )
    const button = (label: string, action: Exec, place: string, group: string): HTMLElement => {
        const element: HTMLElement = <div className={`button ${group} ${place}`}>{label}</div>
        lifecycle.own(Events.subscribe(element, "click", () => action()))
        return element
    }
    const presses = (element: HTMLElement, others: ReadonlyArray<HTMLElement>): HTMLElement => {
        const press = (pressed: boolean) => () => others.forEach(other => other.classList.toggle("pressed", pressed))
        lifecycle.ownAll(
            Events.subscribe(element, "pointerdown", press(true)),
            Events.subscribe(element, "pointerup", press(false)),
            Events.subscribe(element, "pointerleave", press(false)),
            Events.subscribe(element, "pointercancel", press(false)))
        return element
    }
    const state: { active: int, fired: int, reported: boolean } = {active: slot.getValue(), fired: NoSlot, reported: false}
    const tiles: ReadonlyArray<HTMLElement> =
        Arrays.create(index => <div className="tile" tabIndex={-1}>{String(index + 1)}</div>, PatternCount)
    const offTile: HTMLElement = <div className="tile off">Off</div>
    const updateTiles = () => {
        const playing = project.isPlaying.getValue() && state.reported
        const active = playing ? state.active : slot.getValue()
        const fired = playing ? state.fired : NoSlot
        tiles.forEach((tile, index) => {
            tile.classList.toggle("active", active === index)
            tile.classList.toggle("fired", fired === index)
        })
        offTile.classList.toggle("active", active === Off)
        offTile.classList.toggle("fired", fired === Off)
    }
    const patternTemplate = patterns.patternModel(0)
    const isCopied = (value: unknown): value is CopiedPattern => isRecord(value)
        && (!isDefined(value.groove) || (typeof value.groove === "string" && UUID.validateString(value.groove)))
        && clipboard.matches(patternTemplate, value.pattern)
    const copyPattern = (index: int): CopiedPattern => ({pattern: patterns.patternModel(index), groove: boxes.targetOf(grooveOf(index))})
    const applyPattern = (index: int, {pattern, groove}: CopiedPattern): void => act(() => {
        patterns.writePattern(index, pattern)
        boxes.refer(grooveOf(index), groove ?? undefined)
    })
    tiles.forEach((tile, index) => lifecycle.ownAll(
        Events.subscribe(tile, "pointerdown", () => tile.focus()),
        Events.subscribe(tile, "click", () => select(index)),
        ui.contextMenu(tile, () => [
            ...ui.automationEntries(slot),
            {label: "Copy pattern", separatorBefore: true, action: () => clipboard.write(PatternEntry, copyPattern(index))},
            {
                label: "Paste pattern", selectable: clipboard.pastable(PatternEntry, isCopied),
                action: () => clipboard.paste(PatternEntry, isCopied, copied => applyPattern(index, copied))
            }
        ])))
    const circles: HTMLElement = <div className="circles">{tiles}{offTile}</div>
    const focused = (): int => tiles.findIndex(tile => tile === document.activeElement)
    lifecycle.ownAll(
        clipboard.install(circles, PatternEntry, isCopied, {
            canCopy: () => focused() >= 0,
            canPaste: () => focused() >= 0,
            copy: () => {
                const index = focused()
                return index >= 0 ? Option.wrap(copyPattern(index)) : Option.None
            },
            paste: copied => {
                const index = focused()
                if (index >= 0) {applyPattern(index, copied)}
            }
        }),
        Events.subscribe(offTile, "click", () => select(Off)),
        ui.contextMenu(offTile, () => ui.automationEntries(slot)))
    const stepPulses = (): number =>
        SurgeonModel.RatePulses[clamp(live(Surgeon.Rate).getValue(), 0, SurgeonModel.RatePulses.length - 1)]
    const playingStep = (): int => Math.max(0, Math.floor(project.position.getValue() / stepPulses()))
    const painted = {step: -1}
    const display = factory.canvas(({context: graphics, width: actualWidth, height: actualHeight, devicePixelRatio}) => {
        const pattern = patterns.liveModel()
        const playing = project.isPlaying.getValue()
        const sounding = slot.getValue() !== Off
        const position = playingStep()
        painted.step = position
        const thickness = devicePixelRatio * 4
        const pitchBottom = actualHeight * 0.5
        const middle = pitchBottom / 2
        const reach = middle - thickness / 2
        graphics.clearRect(0, 0, actualWidth, actualHeight)
        graphics.globalAlpha = sounding ? 1.0 : 0.35
        graphics.strokeStyle = theme.grid(0.3)
        graphics.lineWidth = devicePixelRatio
        graphics.setLineDash([2 * devicePixelRatio, 3 * devicePixelRatio])
        graphics.beginPath()
        graphics.moveTo(0, middle)
        graphics.lineTo(actualWidth, middle)
        graphics.stroke()
        graphics.setLineDash([])
        const {pitch, lanes} = pattern
        const phase = SurgeonModel.phase(pattern, position)
        const {position: read, passes} = phase.unwrapOrElse({position: 0, passes: Arrays.create(() => 0, lanes.length + 1)})
        const shown = playing && sounding && phase.nonEmpty()
        const steps = clamp(pitch.steps, 1, SurgeonModel.MaxSteps)
        const pass = passes[0]
        const width = actualWidth / steps
        for (let index = 0; index < steps; index++) {
            const {offset, kind, slide} = SurgeonModel.stepAt(pitch, index, pass)
            const current = shown && index === read % steps
            const x = index * width
            if (kind === SurgeonModel.Kind.Rest) {
                graphics.fillStyle = theme.grid(current ? 0.6 : 0.25)
                graphics.fillRect(x + devicePixelRatio, middle - devicePixelRatio, width - devicePixelRatio * 2, devicePixelRatio * 2)
                continue
            }
            const y = middle - offset / Math.max(pitch.range, 1.0) * reach
            if (slide && (index > 0 || pass > 0)) {
                const from = index > 0 ? SurgeonModel.stepAt(pitch, index - 1, pass) : SurgeonModel.stepAt(pitch, steps - 1, pass - 1)
                if (from.kind !== SurgeonModel.Kind.Rest) {
                    graphics.strokeStyle = theme.display(0.5)
                    graphics.beginPath()
                    graphics.moveTo(x - width * 0.5, middle - from.offset / Math.max(pitch.range, 1.0) * reach)
                    graphics.lineTo(x + devicePixelRatio, y)
                    graphics.stroke()
                }
            }
            graphics.fillStyle = current ? theme.color("white") : theme.display(0.8)
            graphics.beginPath()
            graphics.roundRect(x + devicePixelRatio, y - thickness / 2,
                (width - devicePixelRatio * 2) * (kind === SurgeonModel.Kind.Tie ? 1.0 : 0.5), thickness, thickness / 2)
            graphics.fill()
        }
        const laneHeight = (actualHeight - pitchBottom) / Surgeon.LaneCount
        const letter = devicePixelRatio * 12
        graphics.font = theme.font(8 * devicePixelRatio)
        graphics.textBaseline = "middle"
        lanes.forEach((lane, laneIndex) => {
            const top = pitchBottom + laneIndex * laneHeight
            const count = clamp(lane.steps, 1, SurgeonModel.MaxSteps)
            const barWidth = (actualWidth - letter) / count
            const height = laneHeight - devicePixelRatio * 3
            graphics.fillStyle = theme.color(LaneColors[laneIndex])
            graphics.fillText(LaneNames[laneIndex], 0, top + (laneHeight + devicePixelRatio * 3) / 2)
            for (let index = 0; index < count; index++) {
                const amount = SurgeonModel.laneValueAt(lane, index, passes[laneIndex + 1])
                const current = shown && index === read % count
                const filled = Math.max(devicePixelRatio, amount * height)
                graphics.fillStyle = current ? theme.color("white") : theme.color(LaneColors[laneIndex], 0.75)
                graphics.fillRect(letter + index * barWidth, top + laneHeight - filled,
                    Math.max(devicePixelRatio, index === count - 1 ? barWidth : barWidth - devicePixelRatio), filled)
            }
        })
        graphics.globalAlpha = 1.0
    })
    lifecycle.ownAll(
        project.subscribeToUpdates(display.update),
        slot.subscribe(updateTiles),
        project.isPlaying.subscribe(() => {
            state.reported = false
            updateTiles()
            display.update()
        }),
        project.integers(Surgeon.StateAddress, ([active, fired]) => {
            if (state.reported && active === state.active && fired === state.fired) {return}
            state.active = active
            state.fired = fired
            state.reported = true
            updateTiles()
        }),
        AnimationFrame.add(() => {if (project.isPlaying.getValue() && playingStep() !== painted.step) {display.update()}})
    )
    const rollModel = (specs: ReadonlyArray<Surgeon.Spec>, change: Procedure<SurgeonModel.Pattern>) => () => act(() => {
        const model = patterns.liveModel()
        change(model)
        patterns.writeLiveKeys(model, specs)
    })
    const laneRolls: ReadonlyArray<HTMLElement> = Arrays.create(index => button("Roll",
            rollModel([Surgeon.Lanes[index][1]], model => model.lanes[index].seed = rollSeed()), `row-3 column-${index * 2 + 2}`, "lanes"),
        Surgeon.LaneCount)
    const laneControls = Arrays.create(index => {
        const column = 1 + index * 2
        const [steps, seed, mutate] = Surgeon.Lanes[index]
        return [
            control(`${LaneNames[index]} Steps`, live(steps), `row-2 column-${column} lane lane-${index}`),
            control("Seed", live(seed), `row-2 column-${column + 1}`),
            control("Mutate", live(mutate), `row-3 column-${column}`),
            laneRolls[index]
        ]
    }, Surgeon.LaneCount)
    const rollPitch = button("Pitch", rollModel([Surgeon.Pitch[0]], model => model.pitch.seed = rollSeed()),
        "row-4 column-1 span-2", "roll")
    const rollLanes = presses(button("Lanes", rollModel(Surgeon.Lanes.map(([, seed]) => seed),
        model => model.lanes.forEach(lane => lane.seed = rollSeed())), "row-4 column-3 span-2", "roll"), laneRolls)
    const rollSound = button("Sound", rollModel(SoundSpecs, model => {
        const {base, amounts} = SurgeonModel.random(rollSeed())
        base.forEach((position, index) => model.base[index] = position)
        amounts.forEach((row, index) => model.amounts[index] = row)
    }), "row-4 column-5 span-2", "roll")
    const rollAll = presses(button("All", () => act(() =>
            patterns.writeLive(SurgeonModel.rollAll(patterns.liveModel(), rollSeed()))), "row-4 column-7 span-2", "roll"),
        [rollPitch, rollLanes, rollSound, ...laneRolls])
    const loops: HTMLElement = (
        <section className="loops">
            <div className="band pitch row-1"/>
            <div className="band lanes rows-2-3"/>
            <div className="band roll row-4"/>
            <h3 className="rotated pitch row-1">PITCH</h3>
            {Surgeon.Pitch.map((spec, index) => control(spec.name, live(spec), `row-1 column-${index + 1}`))}
            <h3 className="rotated lanes rows-2-3">LANES</h3>
            {laneControls}
            <h3 className="rotated roll row-4">ROLL</h3>
            {rollPitch}
            {rollLanes}
            {rollSound}
            {rollAll}
        </section>
    )
    const amountCell = (param: int, lane: int): HTMLElement => {
        const parameter = live(Surgeon.Amounts[param][lane])
        const column = ToneParams.includes(param) ? param + 1 : param - 7
        const cell: HTMLElement = (
            <div className={`cell amount row-${lane + 3} column-${column} lane-${lane}`}>
                {dragging(parameter)}
            </div>
        )
        lifecycle.own(parameter.catchupAndSubscribe(owner =>
            cell.classList.toggle("zero", Math.round(owner.getValue() * 100) === 0)))
        return cell
    }
    const sound = (params: ReadonlyArray<int>): HTMLElement => (
        <section className="sound">
            {params.map((param, index) => <h3 className={`caption row-1 column-${index + 1}`}>{Surgeon.Sound[param].name}</h3>)}
            <div className="band base row-2"/>
            <h3 className="rotated base row-2">0</h3>
            {params.map((param, index) => <div className={`cell row-2 column-${index + 1}`}>{dragging(live(Surgeon.Sound[param]))}</div>)}
            {Arrays.create(lane => [
                <div className={`band row-${lane + 3} lane-${lane}`}/>,
                <h3 className={`rotated row-${lane + 3} lane-${lane}`}>{LaneNames[lane]}</h3>,
                params.map(param => amountCell(param, lane))
            ], Surgeon.LaneCount)}
        </section>
    )
    const sections: ReadonlyArray<HTMLElement> = [loops, sound(ToneParams), sound(ShapeParams)]
    const tabs: ReadonlyArray<HTMLElement> = ["LOOPS", "TONE", "SHAPE"].map(label => <h3 className="tab">{label}</h3>)
    tabs.forEach((tab, index) => lifecycle.own(Events.subscribe(tab, "click", () => selectedTab.setValue(index))))
    const selectedGroove = () => grooveOf(selectedPattern.getValue())
    const grooveButton: HTMLElement = factory.grooveButton(selectedGroove, <label>Groove{factory.icon("Dropdown")}</label>)
    const grooveIndicator: HTMLElement = <div className="indicator"/>
    const updateGroove = () => grooveIndicator.classList.toggle("set", isDefined(boxes.targetOf(selectedGroove())))
    lifecycle.ownAll(selectedPattern.subscribe(updateGroove),
        ...Arrays.create(index => grooveOf(index).subscribe(updateGroove), PatternCount))
    updateGroove()
    lifecycle.own(selectedTab.catchupAndSubscribe(owner => {
        tabs.forEach((tab, index) => tab.classList.toggle("selected", index === owner.getValue()))
        sections.forEach((section, index) => section.classList.toggle("hidden", index !== owner.getValue()))
    }))
    updateTiles()
    return (
        <div className={className}>
            <nav className="patterns">
                {circles}
                <div className="values">
                    {control("Rate", live(Surgeon.Rate))}
                    {control("Tune", parameters.number("tune"))}
                    {control("Volume", parameters.number("volume"))}
                </div>
            </nav>
            <div className="display">
                <div className="groove">
                    {grooveIndicator}{grooveButton}
                    {inline("Restart", live(Surgeon.Restart), SurgeonModel.MaxRestart + 1)}
                    {inline("Offset", live(Surgeon.Offset), SurgeonModel.MaxOffset * 2 + 1)}
                </div>
                {display.element}
            </div>
            <div className="sections">
                <header>{tabs}</header>
                {sections}
            </div>
        </div>
    )
}
