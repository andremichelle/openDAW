import {beforeEach, describe, expect, it, vi} from "vitest"
import {UUID} from "@opendaw/lib-std"

const files = vi.hoisted(() => new Map<string, Uint8Array>())

vi.mock("../Workers", () => ({
    Workers: {
        Opfs: {
            exists: async (path: string) => files.has(path) || Array.from(files.keys()).some(key => key.startsWith(`${path}/`)),
            read: async (path: string) => files.get(path) ?? Promise.reject(new Error(`NotFound ${path}`)),
            write: async (path: string, bytes: Uint8Array) => {files.set(path, bytes.slice())},
            delete: async (path: string) => {Array.from(files.keys()).filter(key => key === path || key.startsWith(`${path}/`)).forEach(key => files.delete(key))},
            list: async (folder: string) => Array.from(new Set(Array.from(files.keys())
                .filter(path => path.startsWith(`${folder}/`)).map(path => path.substring(folder.length + 1).split("/")[0])))
                .map(name => ({name, kind: "directory"}))
        }
    }
}))

import {AudioFileBox} from "@opendaw/studio-boxes"
import {ProjectSkeleton} from "@opendaw/studio-adapters"
import {SampleGarbage} from "../samples/SampleGarbage"
import {SampleStorage} from "../samples/SampleStorage"
import {ProjectCopies} from "./ProjectCopies"
import {ProjectStorage} from "./ProjectStorage"

describe("ProjectCopies", () => {
    beforeEach(() => files.clear())
    const [mine, other] = [UUID.generate(), UUID.generate()]
    const write = (project: UUID.Bytes, label: string, created: number) =>
        ProjectCopies.write({name: "Song", project: UUID.toString(project), label, created}, new Uint8Array([created]).buffer)

    it("lists a project's copies, the newest first, with their bytes", async () => {
        expect(await ProjectCopies.list(mine)).toEqual([])
        await write(mine, "Reverb 2", 1)
        await write(other, "Delay 3", 2)
        const last = await write(mine, "Reverb 3", 3)
        expect((await ProjectCopies.list(mine)).map(({label}) => label)).toEqual(["Reverb 3", "Reverb 2"])
        expect(new Uint8Array(await ProjectCopies.read(last.id))).toEqual(new Uint8Array([3]))
        await ProjectCopies.remove(last.id)
        expect((await ProjectCopies.list(mine)).map(({label}) => label)).toEqual(["Reverb 2"])
    })
    it("leaves out a copy whose description is damaged", async () => {
        const {id} = await write(mine, "Reverb 2", 1)
        files.set(`projects/before-update/${id}/meta.json`, new TextEncoder().encode("{"))
        expect(await ProjectCopies.list(mine)).toEqual([])
    })
    it("keeps the recording a copy needs when the studio cleans up, until the copy is gone", async () => {
        const [take, unused] = [UUID.generate(), UUID.generate()]
        const {boxGraph} = ProjectSkeleton.empty({createDefaultUser: true, createOutputMaximizer: false})
        boxGraph.beginTransaction()
        AudioFileBox.create(boxGraph, take, box => box.fileName.setValue("Take 1"))
        const {id} = await ProjectCopies.write({name: "Song", project: UUID.toString(mine), label: "Reverb 2", created: 1}, ProjectSkeleton.encode(boxGraph))
        const store = async (uuid: UUID.Bytes) => {
            files.set(`${SampleStorage.Folder}/${UUID.toString(uuid)}/audio.wav`, new Uint8Array([1]))
            await SampleGarbage.mark(uuid)
        }
        await store(take)
        await store(unused)
        expect((await ProjectCopies.listUsedAssets(AudioFileBox)).get(UUID.toString(take))).toEqual(["Song (before update)"])
        expect(await SampleGarbage.purge()).toEqual([UUID.toString(unused)])
        await ProjectCopies.remove(id)
        expect(await SampleGarbage.purge()).toEqual([UUID.toString(take)])
    })
    it("goes with its project", async () => {
        await write(mine, "Reverb 2", 1)
        await write(other, "Delay 3", 2)
        await ProjectStorage.deleteProject(mine)
        expect(await ProjectCopies.list(mine)).toEqual([])
        expect(await ProjectCopies.list(other)).toHaveLength(1)
    })
})
