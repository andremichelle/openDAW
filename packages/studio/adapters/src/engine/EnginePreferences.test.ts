import {afterEach, beforeEach, describe, expect, it, vi} from "vitest"
import {Subscription} from "@opendaw/lib-std"
import {Messenger} from "@opendaw/lib-runtime"
import {PreferencesClient, PreferencesHost} from "@opendaw/lib-fusion"
import {EngineSettings, EngineSettingsSchema} from "./EnginePreferencesSchema"

const EngineSettingsDefaults = EngineSettingsSchema.parse({})

const waitForBroadcast = (): Promise<void> => new Promise(resolve => setTimeout(resolve, 10))

interface TestContext {
    mainChannel: BroadcastChannel
    audioChannel: BroadcastChannel
    host: PreferencesHost<EngineSettings>
    hostSync: Subscription
    client: PreferencesClient<EngineSettings>
}

describe("EnginePreferences", () => {
    beforeEach<TestContext>(context => {
        const channelName = `engine-preferences-${Math.random()}`
        context.mainChannel = new BroadcastChannel(channelName)
        context.audioChannel = new BroadcastChannel(channelName)
        context.host = new PreferencesHost(EngineSettingsSchema.parse({}))
        context.hostSync = context.host.syncWith(Messenger.for(context.mainChannel))
        context.client = new PreferencesClient(Messenger.for(context.audioChannel), EngineSettingsSchema.parse({}))
    })

    afterEach<TestContext>(context => {
        context.hostSync.terminate()
        context.host.terminate()
        context.client.terminate()
        context.mainChannel.close()
        context.audioChannel.close()
    })

    it<TestContext>("should have default settings on host", ({host}) => {
        expect(host.settings).toEqual(EngineSettingsDefaults)
    })

    it<TestContext>("should have default settings on client before receiving", ({client}) => {
        expect(client.settings).toEqual(EngineSettingsDefaults)
    })

    it<TestContext>("should send initial state to client", async ({client}) => {
        await waitForBroadcast()

        expect(client.settings.metronome.enabled).toBe(EngineSettingsDefaults.metronome.enabled)
        expect(client.settings.metronome.gain).toBe(EngineSettingsDefaults.metronome.gain)
        expect(client.settings.metronome.beatSubDivision).toBe(EngineSettingsDefaults.metronome.beatSubDivision)
    })

    it<TestContext>("should broadcast changes to client", async ({host, client}) => {
        await waitForBroadcast()

        host.settings.metronome.beatSubDivision = 8
        await waitForBroadcast()

        expect(client.settings.metronome.beatSubDivision).toBe(8)
    })

    it<TestContext>("should batch multiple changes within same microtask", async ({host, client}) => {
        await waitForBroadcast()

        const updateSpy = vi.fn()
        client.catchupAndSubscribe(updateSpy, "metronome")
        updateSpy.mockClear()

        host.settings.metronome.enabled = false
        host.settings.metronome.gain = -12.0
        host.settings.metronome.beatSubDivision = 2
        await waitForBroadcast()

        expect(updateSpy).toHaveBeenCalledTimes(1)
        expect(client.settings.metronome.enabled).toBe(false)
        expect(client.settings.metronome.gain).toBe(-12.0)
        expect(client.settings.metronome.beatSubDivision).toBe(2)
    })

    it<TestContext>("should support catchupAndSubscribe on host", ({host}) => {
        const observer = vi.fn()
        host.catchupAndSubscribe(observer, "metronome", "enabled")

        expect(observer).toHaveBeenCalledWith(false)

        host.settings.metronome.enabled = true
        expect(observer).toHaveBeenCalledWith(true)
    })

    it<TestContext>("should support catchupAndSubscribe on client", async ({host, client}) => {
        await waitForBroadcast()

        const observer = vi.fn()
        client.catchupAndSubscribe(observer, "metronome", "gain")
        expect(observer).toHaveBeenCalledWith(EngineSettingsDefaults.metronome.gain)

        observer.mockClear()
        host.settings.metronome.gain = -3.0
        await waitForBroadcast()

        expect(observer).toHaveBeenCalledWith(-3.0)
    })

    it<TestContext>("should only notify changed keys on client", async ({host, client}) => {
        await waitForBroadcast()

        const metronomeObserver = vi.fn()
        client.catchupAndSubscribe(metronomeObserver, "metronome")
        metronomeObserver.mockClear()

        host.settings.metronome.gain = -9.0
        await waitForBroadcast()

        expect(metronomeObserver).toHaveBeenCalledTimes(1)
    })
})

describe("EngineSettingsSchema", () => {
    it("keeps stored playback settings saved before chaseNotes and chaseNotesOnLoopWrap existed and turns both on", () => {
        const stored = {playback: {timestampEnabled: false, pauseOnLoopDisabled: true, truncateNotesAtRegionEnd: true}}
        expect(EngineSettingsSchema.parse(stored).playback).toEqual({
            timestampEnabled: false, pauseOnLoopDisabled: true, truncateNotesAtRegionEnd: true, chaseNotes: true, chaseNotesOnLoopWrap: true
        })
    })
})
