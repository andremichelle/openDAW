import {describe, expect, it} from "vitest"
import {Func, panic} from "@opendaw/lib-std"
import {ScriptHost, ScriptHostProtocol} from "@opendaw/studio-scripting"
import {ScriptRehearsal} from "./ScriptRehearsal"

const context = {sampleRate: 48000, baseFrequency: 440.0}

// a host that runs `script` against the wrapped studio, `shown` lists what the studio opened
const rehearse = (script: (studio: ScriptHostProtocol) => Promise<unknown>, hasProject: boolean = false) => {
    const shown: Array<string> = []
    const studio: ScriptHostProtocol = {
        openProject: async () => {
            await new Promise(resolve => setTimeout(resolve, 10))
            shown.push("project")
        },
        applyUpdates: async () => {shown.push("updates")},
        hasProject: async () => hasProject,
        fetchProject: async () => hasProject ? {buffer: new ArrayBuffer(0), name: "Song"} : panic("No project available"),
        showInfo: async headline => {shown.push(`info ${headline}`)},
        showDialog: async ({headline}) => {
            shown.push(`dialog ${headline}`)
            return null
        },
        addSample: () => panic("unused"),
        listSamples: async () => [],
        renderMixdown: () => panic("unused"),
        saveFile: async (_buffer, name) => {shown.push(`file ${name}`)}
    }
    const create = (wrap: Func<ScriptHostProtocol, ScriptHostProtocol>) => {
        const wrapped = wrap(studio)
        return {evaluateScript: () => script(wrapped).then(() => null)} as unknown as ScriptHost
    }
    return ScriptRehearsal.run(create, "", context).then(outcome => ({outcome, shown}))
}

describe("ScriptRehearsal", () => {
    it("waits for the project a script opens, and passes over what it says about it", async () => {
        const {outcome, shown} = await rehearse(async studio => {
            studio.openProject(new ArrayBuffer(0))
            await studio.showInfo("Done", "")
        })
        expect(outcome).toEqual({type: "project"})
        expect(shown).toEqual(["project"])
    })

    it("stops at the first dialog, info or file and leaves it unanswered", async () => {
        const after: Array<string> = []
        const asking = await rehearse(async studio => {
            await studio.showDialog({headline: "Pad", okText: "Ok", fields: []})
            after.push("went on")
        })
        const telling = await rehearse(studio => studio.showInfo("Inventory", ""), true)
        const saving = await rehearse(studio => studio.saveFile(new ArrayBuffer(0), "a.wav", "audio/wav"), true)
        expect([asking, telling, saving].map(({outcome}) => outcome.type)).toEqual(["dialog", "dialog", "dialog"])
        expect([asking, telling, saving].flatMap(({shown}) => shown)).toEqual(["dialog Pad", "info Inventory", "file a.wav"])
        expect(after).toEqual([])
    })

    it("tells a script that asked for the open project from one that does nothing", async () => {
        const asked = await rehearse(async studio => {
            if (!await studio.hasProject()) {await studio.showInfo("Cleanup", "No project is open.")}
        })
        expect(asked).toEqual({outcome: {type: "nothing", asked: true}, shown: []})
        expect((await rehearse(studio => studio.fetchProject())).outcome).toEqual({type: "nothing", asked: true})
        expect((await rehearse(async () => {})).outcome).toEqual({type: "nothing", asked: false})
    })

    it("hands on the error of a script", async () => {
        await expect(rehearse(async () => panic("broken"))).rejects.toThrow("broken")
    })
})
