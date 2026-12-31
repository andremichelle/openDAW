// @vitest-environment jsdom

import {afterEach, beforeAll, beforeEach, describe, expect, it, vi} from "vitest"
import {
    DefaultObservableValue, Exec, MutableObservableOption, Option, Provider, RuntimeNotifier, Terminator
} from "@opendaw/lib-std"
import {PPQN} from "@opendaw/lib-dsp"
import {InstrumentFactories, ProjectSkeleton} from "@opendaw/studio-adapters"
import type {Project, ProjectEnv} from "@opendaw/studio-core"
import type {StudioService} from "@/service/StudioService"
import type {Tutorial, TutorialAction} from "./Tutorial"
import type {TutorialLoading} from "./Tutorials"
import {DeviceBrowserTarget, TutorialTargets} from "./TutorialTargets"

const frames = vi.hoisted(() => new Set<() => void>())
const surface = vi.hoisted(() => ({floating: null as unknown as HTMLElement}))
const loading = vi.hoisted(() => ({load: (_uuid: string): Promise<unknown> => Promise.reject(new Error("not set"))}))

vi.mock("@opendaw/lib-dom", async importOriginal => {
    const original = await importOriginal<typeof import("@opendaw/lib-dom")>()
    return {
        ...original,
        Html: {...original.Html, adoptStyleSheet: (_css: string, prefix?: string) => prefix ?? "C"},
        AnimationFrame: {
            ...original.AnimationFrame,
            add: (exec: Exec) => {
                frames.add(exec)
                return {terminate: () => frames.delete(exec)}
            }
        }
    }
})
vi.mock("@/ui/surface/Surface", () => ({
    Surface: {get: () => ({owner: window, width: 1500, height: 800, floating: surface.floating})}
}))
vi.mock("./Tutorials", () => ({Tutorials: {load: (uuid: string) => loading.load(uuid), reportDone: () => Promise.resolve()}}))

const env = {
    audioContext: undefined, audioWorklets: undefined, sampleManager: undefined, soundfontManager: undefined,
    sampleService: undefined, soundfontService: undefined
} as unknown as ProjectEnv

const tutorialOf = (...actions: ReadonlyArray<TutorialAction>): Tutorial =>
    ({version: 1, name: "Test", chapters: [{headline: "Test", steps: actions.map(action => ({text: "Do it.", action}))}], closing: "The end."})

const load = async () => {
    vi.stubGlobal("AudioWorkletNode", class {})
    const [{Project}, {TutorialPlayer}, {TutorialSession}, {RouteLocation}, {Dialogs}] = await Promise.all([
        import("@opendaw/studio-core"), import("./TutorialPlayer"), import("./TutorialSession"), import("@opendaw/lib-jsx"),
        import("@/ui/components/dialogs")])
    return {Project, TutorialPlayer, TutorialSession, RouteLocation, Dialogs}
}

const addSynth: TutorialAction = {type: "add-instrument", instrument: "Vaporisateur", as: "synth"}

describe("TutorialPlayer", () => {
    let modules: Awaited<ReturnType<typeof load>>
    let lifecycle: Terminator
    beforeAll(async () => {
        modules = await load()
        // jsdom has neither
        Object.assign(HTMLElement.prototype, {showPopover: () => {}, scrollIntoView: () => {}})
    })
    beforeEach(() => {
        lifecycle = new Terminator()
        surface.floating = document.createElement("div")
        document.body.append(surface.floating)
    })
    afterEach(() => {
        studio.current?.profile.clear()
        studio.current = undefined
        lifecycle.terminate()
        document.body.replaceChildren()
        vi.restoreAllMocks()
        expect(frames.size).toBe(0)
        expect(modules.TutorialSession.active.getValue()).toBe(false)
    })

    const studio: { current?: ReturnType<typeof createStudio> } = {}
    const runFrame = () => [...frames].forEach(exec => exec())
    const card = () => document.querySelector(".GuideCard")
    const headline = () => card()?.querySelector("h1")?.textContent
    const newProject = () => modules.Project.fromSkeleton(env, ProjectSkeleton.empty({createDefaultUser: true, createOutputMaximizer: true}))

    const createStudio = () => {
        const profile = new MutableObservableOption<{ project: Project }>()
        const view = {left: 0}
        const zoomRange = vi.fn(() => {view.left = 0})
        const clips = {visible: new DefaultObservableValue(false)}
        // the studio opens the clips of a project before the player hears of it
        profile.subscribe(() => {if (opensClips.value) {clips.visible.setValue(true)}})
        const opensClips = {value: false}
        const service = {
            projectProfileService: profile,
            get project() {return profile.unwrap().project},
            get hasProfile() {return profile.nonEmpty()},
            newProject: vi.fn(async () => {
                profile.wrap({project: newProject()})
                return true
            }),
            engine: {isPlaying: new DefaultObservableValue(false)},
            timeline: {
                clips, primaryVisibility: {chords: new DefaultObservableValue(true)},
                snapping: {value: () => 240, floor: (position: number) => position, units: []},
                range: {unitToX: (position: number) => position - view.left, zoomRange, showUnitInterval: () => {}}
            },
            layout: {browseScope: new DefaultObservableValue(0)},
            panelLayout: {getByType: () => ({panelState: Option.None})}
        } as unknown as StudioService
        return {service, profile, view, zoomRange, clips, opensClips}
    }

    const start = async (tutorial: Tutorial, onDone: Provider<Promise<void>> = () => Promise.resolve()) => {
        const current = createStudio()
        studio.current = current
        expect(await modules.TutorialPlayer.start(current.service, tutorial, "", onDone)).toEqual({type: "started"})
        return current
    }

    const createBrowser = (picked: { value: boolean }) => {
        const dialog = document.createElement("dialog")
        Object.defineProperty(dialog, "open", {value: true, writable: true})
        document.body.append(dialog)
        const browserLifecycle = lifecycle.own(new Terminator())
        const part = () => dialog.appendChild(document.createElement("div"))
        const filters = [new DefaultObservableValue(false), new DefaultObservableValue(true)]
        const target: DeviceBrowserTarget = {
            dialog, slot: {type: "new-instrument"}, list: part(), search: part(), ok: part(), cancel: part(),
            filters, tagName: new DefaultObservableValue("Pads"), searchText: new DefaultObservableValue("reverb"),
            placeOf: () => ({type: "loading"}), isPicked: () => picked.value
        }
        TutorialTargets.offer(browserLifecycle, TutorialTargets.deviceBrowser, target)
        const close = () => {
            Reflect.set(dialog, "open", false)
            dialog.remove()
            browserLifecycle.terminate()
        }
        return {target, close}
    }

    const settingsOf = ({filters, tagName, searchText}: DeviceBrowserTarget) =>
        [filters.map(model => model.getValue()), tagName.getValue(), searchText.getValue()]

    it("shows the last card when the last step ends in the Device Browser", async () => {
        const onDone = vi.fn(() => Promise.resolve())
        const {service} = await start(tutorialOf(addSynth), onDone)
        const {target, close} = createBrowser({value: true})
        runFrame()
        expect(target.dialog.contains(card())).toBe(true)
        const {editing, api} = service.project
        editing.modify(() => api.createAnyInstrument(InstrumentFactories.Vaporisateur))
        close()
        runFrame()
        expect(onDone).toHaveBeenCalledTimes(1)
        expect(headline()).toBe("Done")
        expect(surface.floating.contains(card())).toBe(true)
        runFrame()
        expect(onDone).toHaveBeenCalledTimes(1)
    })

    it("shows a spinner instead of Close until the community has the report", async () => {
        const report = Promise.withResolvers<void>()
        const {service} = await start(tutorialOf(addSynth), () => report.promise)
        const isBusy = () => {
            const button = card()?.querySelector<HTMLButtonElement>("button.plain")
            return [button?.classList.contains("busy"), button?.disabled]
        }
        runFrame()
        expect(isBusy()).toEqual([false, false])
        const {editing, api} = service.project
        editing.modify(() => api.createAnyInstrument(InstrumentFactories.Vaporisateur))
        runFrame()
        expect(headline()).toBe("Done")
        expect(isBusy()).toEqual([true, true])
        report.resolve()
        await new Promise(resolve => setTimeout(resolve, 0))
        runFrame()
        expect(isBusy()).toEqual([false, false])
    })

    it("gives the filters of the Device Browser back, and leaves them alone after the end", async () => {
        const {service} = await start(tutorialOf(addSynth))
        const {target, close} = createBrowser({value: false})
        const before = settingsOf(target)
        runFrame()
        expect(settingsOf(target)).toEqual([[true, true], "", ""])
        target.searchText.setValue("vapo")
        const {editing, api} = service.project
        editing.modify(() => api.createAnyInstrument(InstrumentFactories.Vaporisateur))
        close()
        runFrame()
        expect(headline()).toBe("Done")
        expect(settingsOf(target)).toEqual(before)
        const other = createBrowser({value: false})
        runFrame()
        other.close()
        runFrame()
        expect(settingsOf(other.target)).toEqual(before)
    })

    it("keeps the clips of a project that is opened during a tutorial", async () => {
        const {profile, clips, opensClips} = await start(tutorialOf(addSynth))
        runFrame()
        opensClips.value = true
        const notify = vi.spyOn(RuntimeNotifier, "notify")
        profile.wrap({project: newProject()})
        expect(card()).toBeNull()
        expect(clips.visible.getValue()).toBe(true)
        expect(notify).not.toHaveBeenCalled()
    })

    it("says that a saved copy ends the tutorial", async () => {
        const {profile, service} = await start(tutorialOf(addSynth))
        runFrame()
        const notify = vi.spyOn(RuntimeNotifier, "notify")
        profile.wrap({project: service.project.copy()})
        expect(card()).toBeNull()
        expect(notify).toHaveBeenCalledTimes(1)
    })

    it("never gives the focus to a button of the card", async () => {
        await start(tutorialOf(addSynth))
        runFrame()
        const buttons = [...card()?.querySelectorAll("button") ?? []]
        // Next and Quit
        expect(buttons).toHaveLength(2)
        buttons.forEach(button => {
            expect(button.tabIndex).toBe(-1)
            expect(button.dispatchEvent(new MouseEvent("mousedown", {bubbles: true, cancelable: true}))).toBe(false)
        })
    })

    it("asks before it quits, with Continue as the primary button on the right", async () => {
        const approve = vi.spyOn(modules.Dialogs, "approve").mockResolvedValue(false)
        await start(tutorialOf(addSynth))
        runFrame()
        card()?.querySelector<HTMLButtonElement>("button.plain")?.click()
        await Promise.resolve()
        expect(approve).toHaveBeenCalledWith(expect.objectContaining({approveText: "Quit", cancelText: "Continue", reverse: false}))
        expect(card()).not.toBeNull()
    })

    it("moves the view to a short chord once, the user may look elsewhere", async () => {
        const {view, zoomRange} = await start(tutorialOf({type: "add-chord", bar: 1, degree: 1, start: 0, duration: PPQN.Quarter}))
        const canvas = document.createElement("canvas")
        canvas.getBoundingClientRect = () => new DOMRect(0, 0, 4000, 20)
        document.body.append(canvas)
        TutorialTargets.offer(lifecycle, TutorialTargets.chordTrack, canvas)
        runFrame()
        expect(zoomRange).toHaveBeenCalledTimes(1)
        view.left = 10_000
        runFrame()
        runFrame()
        expect(view.left).toBe(10_000)
        view.left = 0
        runFrame()
        view.left = 10_000
        runFrame()
        expect(zoomRange).toHaveBeenCalledTimes(1)
    })

    describe("open", () => {
        const uuid = "740a9318-9e11-4b34-b791-317fc5a30dab"
        const loaded: TutorialLoading = {type: "loaded", tutorial: tutorialOf(addSynth), page: ""}

        const openSlowly = async (answer: TutorialLoading, whileLoading: Exec) => {
            const {promise, resolve} = Promise.withResolvers<TutorialLoading>()
            loading.load = () => promise
            const current = createStudio()
            studio.current = current
            modules.RouteLocation.get().navigateTo(`/tutorials/${uuid}`)
            const opening = modules.TutorialPlayer.open(current.service, uuid)
            whileLoading()
            resolve(answer)
            await opening
            return current
        }

        it("starts when the user waited", async () => {
            const {service} = await openSlowly(loaded, () => {})
            expect(service.newProject).toHaveBeenCalledTimes(1)
            runFrame()
            expect(headline()).toBe("Test")
        })

        it("does not replace what the user opened in the meantime", async () => {
            const {service} = await openSlowly(loaded, () => modules.RouteLocation.get().navigateTo("/create"))
            expect(service.newProject).not.toHaveBeenCalled()
            expect(frames.size).toBe(0)
        })

        it("does not send a user who left to another page when the loading fails", async () => {
            const info = vi.spyOn(RuntimeNotifier, "info")
            await openSlowly({type: "unreachable"}, () => modules.RouteLocation.get().navigateTo("/manuals"))
            expect(modules.RouteLocation.get().path).toBe("/manuals")
            expect(info).not.toHaveBeenCalled()
        })
    })
})
