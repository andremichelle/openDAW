import {describe, expect, it, vi} from "vitest"
import {MutableObservableOption, Option, Terminable, UUID} from "@opendaw/lib-std"
import {ProjectSkeleton} from "@opendaw/studio-adapters"
import type {ProjectProfile} from "@opendaw/studio-core"
import {ProjectTitle} from "./ProjectTitle"

vi.hoisted(() => {
    if (Reflect.get(globalThis, "AudioWorkletNode") === undefined) {Reflect.set(globalThis, "AudioWorkletNode", class {})}
})
const sampleManager = () => ({
    getOrCreate: (uuid: UUID.Bytes) => ({
        get data() {return Option.None}, get peaks() {return Option.None}, get uuid() {return uuid},
        get state() {return {type: "idle"} as const}, invalidate() {}, subscribe: () => Terminable.Empty
    }), record: () => {}, invalidate: () => {}, remove: () => {}, register: () => Terminable.Empty
})
const setup = async () => {
    const {Project} = await import("@opendaw/studio-core")
    return Project.fromSkeleton({
        audioContext: undefined, audioWorklets: undefined, sampleManager: sampleManager(),
        soundfontManager: undefined, sampleService: undefined, soundfontService: undefined
    } as unknown as Parameters<typeof Project.fromSkeleton>[0],
    ProjectSkeleton.empty({createDefaultUser: true, createOutputMaximizer: false}))
}

const createProfile = async (name: string) => {
    const {ProjectMeta, ProjectProfile} = await import("@opendaw/studio-core")
    return new ProjectProfile(UUID.generate(), await setup(), ProjectMeta.init(name), Option.None, true)
}

const change = ({project: {editing, timelineBox: {bpm}}}: ProjectProfile) => editing.modify(() => bpm.setValue(bpm.getValue() + 1))

describe("ProjectTitle", () => {
    it("shows the open project and returns to the page's title", async () => {
        const profiles = new MutableObservableOption<ProjectProfile>()
        const target = {title: "openDAW Studio"}
        const subscription = ProjectTitle.install(profiles, target)
        expect(target.title).toBe("openDAW Studio")
        const profile = await createProfile("My Song")
        profiles.wrap(profile)
        expect(target.title).toBe("My Song - openDAW")
        profiles.clear()
        expect(target.title).toBe("openDAW Studio")
        change(profile)
        expect(target.title).toBe("openDAW Studio")
        subscription.terminate()
    })
    it("marks unsaved changes, also when they are undone", async () => {
        const profile = await createProfile("My Song")
        const titles: Array<string> = []
        const subscription = ProjectTitle.catchupAndSubscribe(profile, title => {titles.push(title)})
        change(profile)
        expect(titles.at(-1)).toBe("My Song *")
        profile.project.editing.undo()
        expect(titles.at(-1)).toBe("My Song")
        subscription.terminate()
    })
    it("follows a rename and a new cover, both unsaved", async () => {
        const profile = await createProfile("My Song")
        const titles: Array<string> = []
        const subscription = ProjectTitle.catchupAndSubscribe(profile, title => {titles.push(title)})
        profile.updateMetaData("name", "Other")
        expect(titles.at(-1)).toBe("Other *")
        subscription.terminate()
        const second = await createProfile("Cover")
        const covers: Array<string> = []
        const other = ProjectTitle.catchupAndSubscribe(second, title => {covers.push(title)})
        second.updateCover(Option.wrap(new ArrayBuffer(4)))
        expect(covers.at(-1)).toBe("Cover *")
        other.terminate()
    })
})
