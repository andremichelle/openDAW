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
    it("goes with its project", async () => {
        await write(mine, "Reverb 2", 1)
        await write(other, "Delay 3", 2)
        await ProjectStorage.deleteProject(mine)
        expect(await ProjectCopies.list(mine)).toEqual([])
        expect(await ProjectCopies.list(other)).toHaveLength(1)
    })
})
