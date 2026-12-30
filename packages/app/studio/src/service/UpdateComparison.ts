import {Arrays, asInstanceOf, DefaultObservableValue, EmptyProcedure, Func, isDefined, Option, panic, Procedure, Random, UUID} from "@opendaw/lib-std"
import {Promises} from "@opendaw/lib-runtime"
import {PPQN} from "@opendaw/lib-dsp"
import {DeviceSchemaBox, Field} from "@opendaw/lib-box"
import {Pointers} from "@opendaw/studio-enums"
import {ValueEventCollectionBox, ValueEventBox, ValueRegionBox, WclapParameterBox} from "@opendaw/studio-boxes"
import {
    DeviceHost, Devices, InstrumentBox, InstrumentFactories, InstrumentFactory, PluginAdapters,
    PluginDeviceAdapter, PluginManifest, PluginManifests, PluginPresets, ProjectSkeleton, WclapPluginInfo, WclapRehearsal
} from "@opendaw/studio-adapters"
import {
    EffectBox, EffectFactories, EffectFactory, OfflineEngineRenderer, PluginFactories, PluginLoader, PluginPackages, PluginPresetFiles,
    PluginUpdates, Project, ProjectEnv, WclapBoxes, WclapBuilds, WclapBundles, WclapParameters, WclapStates, WclapStorage
} from "@opendaw/studio-core"
import {createWclapRehearser} from "@opendaw/studio-core-wasm"
import {WclapDescriber} from "@/service/WclapDescriber"

// Two versions of a plugin measured against each other (plans/plugin-versions.md, section 5): short test projects made with the
// older one are rendered as they are and after their update. Shown by /plugin-compare, which the openDAW Community asks as well
export namespace UpdateComparison {
    export type Result =
        | { readonly status: "same" }
        // it opens and plays, but it is not the same sound, or that could not be shown
        | { readonly status: "different", readonly reason: string }
        // projects made with the older version do not survive the update
        | { readonly status: "broken", readonly reason: string }

    // one test project: "silent" is the same without the plugin doing anything to the sound
    export type Report = {
        readonly label: string, readonly status: "same" | "silent" | "different" | "broken", readonly reason: string
        readonly older: Rendering, readonly newer: Rendering
    }
    export type Observer = { readonly onPlan: Procedure<number>, readonly onReport: Procedure<Report> }
    export type Format = "wclap" | "odplug"

    export type Rendering = { readonly frames: ReadonlyArray<Float32Array>, readonly failures: ReadonlyArray<string> }
    export type Render = Func<Project, Promise<Rendering>>
    export type Case = { readonly label: string, readonly project: ArrayBufferLike }
    export type Subject = {
        readonly cases: ReadonlyArray<Case>
        readonly update: Func<Project, Promise<void>>
        readonly bypass: Procedure<Project>
    }

    // -120 dB
    const Inaudible = 1.0e-6
    const Audible = 1.0e-3
    const Bars = 2
    export const SampleRate = 48_000
    const Unobserved: Observer = {onPlan: EmptyProcedure, onReport: EmptyProcedure}
    const Seeds = [0x51F3, 0xA2C7, 0x17E9]
    const PresetCount = 12
    const AutomatedCount = 3

    export const isFinite = ({frames}: Rendering): boolean => frames.every(channel => channel.every(Number.isFinite))

    export const peakOf = ({frames}: Rendering): number =>
        frames.reduce((peak, channel) => channel.reduce((peak, value) => Math.max(peak, Math.abs(value)), peak), 0.0)

    export const differenceOf = (a: Rendering, b: Rendering): number =>
        a.frames.length !== b.frames.length || a.frames.some((channel, index) => channel.length !== b.frames[index].length)
            ? Number.POSITIVE_INFINITY
            : a.frames.reduce((peak, channel, index) => channel.reduce((peak, value, position) =>
                Math.max(peak, Math.abs(value - b.frames[index][position])), peak), 0.0)

    const decibel = (difference: number): string => `${(20.0 * Math.log10(difference)).toFixed(0)} dB`

    const reasonOf = (error: unknown): string => error instanceof Error ? error.message : String(error)

    export const run = async (env: ProjectEnv, {cases, update, bypass}: Subject, render: Render,
                              {onPlan, onReport}: Observer = Unobserved): Promise<Result> => {
        const play = async (bytes: ArrayBufferLike, prepare: Func<Project, Promise<void>>): Promise<Rendering> => {
            const project = Project.load(env, new Uint8Array(bytes).slice().buffer)
            const rendered = await Promises.tryCatch(prepare(project).then(() => render(project)))
            project.terminate()
            return rendered.status === "resolved" ? rendered.value : {frames: [], failures: [reasonOf(rendered.error)]}
        }
        const keep = (): Promise<void> => Promise.resolve()
        const judge = async (project: ArrayBufferLike, older: Rendering, newer: Rendering): Promise<Pick<Report, "status" | "reason">> => {
            const works = older.failures.length === 0 && isFinite(older)
            const plays = newer.failures.length === 0 && isFinite(newer)
            if (!works) {return {status: "different", reason: plays ? "the older version does not play" : "neither version plays"}}
            if (!plays) {return {status: "broken", reason: newer.failures.at(0) ?? "the new version puts out values that are no numbers"}}
            const difference = differenceOf(older, newer)
            if (difference > Inaudible) {
                return {status: "different", reason: Number.isFinite(difference) ? `differs by ${decibel(difference)}` : "has another length"}
            }
            if (differenceOf(older, await play(project, keep)) > Inaudible || differenceOf(newer, await play(project, update)) > Inaudible) {
                return {status: "different", reason: "does not sound the same twice"}
            }
            const bypassed = await play(project, async project => bypass(project))
            return {status: peakOf(older) > Audible && differenceOf(older, bypassed) > Audible ? "same" : "silent", reason: ""}
        }
        const verdicts: Array<Pick<Report, "label" | "status" | "reason">> = []
        onPlan(cases.length)
        for (const {label, project} of cases) {
            const older = await play(project, keep)
            const newer = await play(project, update)
            const verdict = await judge(project, older, newer)
            verdicts.push({label, ...verdict})
            onReport({label, ...verdict, older, newer})
        }
        const broken = verdicts.find(({status}) => status === "broken")
        if (isDefined(broken)) {return {status: "broken", reason: `${broken.label}: ${broken.reason}`}}
        const different = verdicts.find(({status}) => status === "different")
        if (isDefined(different)) {return {status: "different", reason: `${different.label}: ${different.reason}`}}
        return verdicts.some(({status}) => status === "same") ? {status: "same"} : {status: "different", reason: "no test made the plugin sound"}
    }

    export const renderOffline: Render = async project => {
        const failures: Array<string> = []
        const {frames} = await OfflineEngineRenderer.renderSection(project, Option.None, {
            type: "song", key: "comparison", label: "Comparison", start: 0, end: Bars * PPQN.Bar, passes: 1, tail: false
        }, new DefaultObservableValue(0.0), undefined, SampleRate, failure => failures.push(failure))
        return {frames, failures}
    }

    // the device under test in a project of its own: an instrument plays a phrase, an effect gets it from a synthesizer
    const projectWith = (env: ProjectEnv, kind: PluginManifest["kind"], instrument: InstrumentFactory, effect: EffectFactory)
        : { readonly project: Project, readonly device: InstrumentBox | EffectBox } => {
        const project = Project.fromSkeleton(env, ProjectSkeleton.empty({createDefaultUser: true, createOutputMaximizer: false}))
        const {api, boxAdapters, editing} = project
        const device = editing.modify(() => {
            const {audioUnitBox, instrumentBox, trackBox} = api.createInstrument(kind === "instrument" ? instrument : InstrumentFactories.Vaporisateur)
            const region = api.createNoteRegion({trackBox, position: 0, duration: Bars * PPQN.Bar})
            const phrase = [[0, 60], [0, 67], [PPQN.Quarter * 2, 48], [PPQN.Bar, 72], [PPQN.Bar + PPQN.Quarter, 55], [PPQN.Bar + PPQN.Quarter * 2, 64]]
            phrase.forEach(([position, pitch]) => api.createNoteEvent({owner: region, position, duration: PPQN.Quarter * 1.5, pitch, velocity: 0.8}))
            if (kind === "instrument") {return instrumentBox}
            const host = boxAdapters.adapterFor(audioUnitBox, Devices.isHost)
            return effect.create(project, DeviceHost.chainFieldOf(host, kind === "midi-effect" ? "midi" : "audio").unwrap("no effect chain"), 0)
        }).unwrap("no device created")
        return {project, device}
    }

    const variation = (env: ProjectEnv, base: ArrayBufferLike, label: string, uuid: UUID.Bytes, change: Procedure<{
        readonly project: Project, readonly device: ReturnType<Project["boxGraph"]["boxes"]>[number]
    }>): Case => {
        const project = Project.load(env, new Uint8Array(base).slice().buffer)
        project.editing.modify(() => change({project, device: project.boxGraph.findBox(uuid).unwrap("device")}))
        const bytes = project.toArrayBuffer()
        project.terminate()
        return {label, project: bytes}
    }

    const automate = (project: Project, target: Field<Pointers.Automation>): void => {
        const {api, boxGraph, rootBoxAdapter} = project
        const unit = rootBoxAdapter.audioUnits.adapters().find(({isInstrument}) => isInstrument) ?? panic("no audio unit")
        const trackBox = api.createAutomationTrack(unit.box, target)
        const events = ValueEventCollectionBox.create(boxGraph, UUID.generate())
        ValueRegionBox.create(boxGraph, UUID.generate(), box => {
            box.duration.setValue(Bars * PPQN.Bar)
            box.loopDuration.setValue(Bars * PPQN.Bar)
            box.events.refer(events.owners)
            box.regions.refer(trackBox.regions)
        })
        const points = [[0, 0.2], [PPQN.Bar, 0.8], [Bars * PPQN.Bar - 1, 0.4]]
        points.forEach(([position, value]) => ValueEventBox.create(boxGraph, UUID.generate(), box => {
            box.position.setValue(position)
            box.value.setValue(value)
            box.events.refer(events.events)
        }))
    }

    // evenly over the whole list
    const spread = <T>(list: ReadonlyArray<T>, count: number): ReadonlyArray<T> => list.length <= count
        ? list : Arrays.create(index => list[Math.floor(index * list.length / count)], count)

    export const odplug = async (env: ProjectEnv, older: ArrayBuffer, newer: ArrayBuffer): Promise<Subject> => {
        const {manifest} = await PluginPackages.installTrial(older)
        const {manifest: target} = await PluginPackages.installTrial(newer)
        await PluginLoader.load(PluginManifests.keyOf(manifest))
        const {project, device: {address: {uuid}}} = projectWith(env, manifest.kind, PluginFactories.instrument(manifest), PluginFactories.effect(manifest))
        const base = project.toArrayBuffer()
        project.terminate()
        const adapterOf = (project: Project): PluginDeviceAdapter =>
            project.boxAdapters.adapterFor(project.boxGraph.findBox(uuid).unwrap("device"), PluginAdapters.isPluginDevice)
        const deviceOf = (project: Project): DeviceSchemaBox => asInstanceOf(project.boxGraph.findBox(uuid).unwrap("device"), DeviceSchemaBox)
        const presets = PluginPresetFiles.of(manifest.boxType).mapOr(file => spread(PluginPresets.ordered(file), PresetCount)
            .map(preset => variation(env, base, `Preset ${preset.name}`, uuid, ({project}) => PluginPresets.apply(deviceOf(project), file, preset))), [])
        const seeded = Seeds.map((seed, index) => variation(env, base, `Random settings ${index + 1}`, uuid, ({project}) => {
            const random = Random.create(seed)
            const {knobs, switches} = adapterOf(project).parameters
            knobs.forEach(knob => knob.setUnitValue(random.uniform()))
            switches.forEach(toggle => toggle.setValue(random.nextBoolean()))
        }))
        const automated = variation(env, base, "Automation", uuid, ({project}) =>
            spread(adapterOf(project).parameters.knobs, AutomatedCount).forEach(knob => automate(project, knob.field)))
        return {
            cases: [{label: "Default settings", project: base}, ...presets, ...seeded, automated],
            update: async project => {await PluginUpdates.run(project, PluginUpdates.devicesOf(project.boxGraph, target), target)},
            bypass: project => project.editing.modify(() => deviceOf(project).enabled.setValue(false))
        }
    }

    const wclapKindOf: Record<WclapDescriber.Kind, PluginManifest["kind"]> = {
        "instrument": "instrument", "audio-effect": "audio-effect", "note-effect": "midi-effect"
    }

    const IsStepped = 1 << 0

    // one plugin of the bundle
    const wclapPlugin = async (env: ProjectEnv, url: string, target: string, info: WclapPluginInfo): Promise<Subject> => {
        const rehearse = createWclapRehearser(WclapBundles.fetch)
        const {params, saved}: WclapRehearsal = await rehearse(url, info.clapId, new Uint8Array(0))
        const kind = wclapKindOf[WclapDescriber.kindOf(info)]
        const {project, device} = projectWith(env, kind, InstrumentFactories.Wclap,
            kind === "midi-effect" ? EffectFactories.MidiNamed.WclapMidi : EffectFactories.AudioNamed.Wclap)
        const uuid = device.address.uuid
        if (!WclapBoxes.is(device)) {return panic("no WebCLAP device")}
        project.editing.modify(() => {
            WclapStates.select(device, url, info.clapId)
            WclapStates.name(project, device, undefined, info.name)
            device.pluginState.setValue(new Int8Array(saved.slice().buffer))
        })
        WclapParameters.reconcile(project, UUID.toString(uuid), params)
        const base = project.toArrayBuffer()
        project.terminate()
        const boxOf = (project: Project): WclapBoxes.Any => {
            const box = project.boxGraph.findBox(uuid).unwrap("device")
            return WclapBoxes.is(box) ? box : panic("no WebCLAP device")
        }
        const parametersOf = (project: Project): ReadonlyArray<WclapParameterBox> => boxOf(project).parameters.pointerHub.incoming()
            .map(({box}) => asInstanceOf(box, WclapParameterBox)).toSorted((a, b) => (a.clapId.getValue() >>> 0) - (b.clapId.getValue() >>> 0))
        const seeded = Seeds.map((seed, index) => variation(env, base, `${info.name}, random settings ${index + 1}`, uuid, ({project}) => {
            const random = Random.create(seed)
            parametersOf(project).forEach(({value, min, max, flags}) => {
                const next = random.nextDouble(min.getValue(), max.getValue())
                value.setValue((flags.getValue() & IsStepped) !== 0 ? Math.round(next) : next)
            })
        }))
        const automated = variation(env, base, `${info.name}, automation`, uuid, ({project}) => {
            project.boxAdapters.adapterFor(boxOf(project), Devices.isAny)
            spread(parametersOf(project), AutomatedCount).forEach(({value: {address}}) =>
                automate(project, project.parameterFieldAdapters.get(address).field))
        })
        return {
            cases: [{label: `${info.name}, default settings`, project: base}, ...seeded, automated],
            update: project => WclapBuilds.run(project, [boxOf(project)], target, ({url, clapId, state}) => rehearse(url, clapId, state)),
            bypass: project => project.editing.modify(() => boxOf(project).enabled.setValue(false))
        }
    }

    // a new version that does not even load breaks every project of the older one, which does
    const compareOdplugs = async (env: ProjectEnv, older: ArrayBuffer, newer: ArrayBuffer, observer: Observer): Promise<Result> => {
        const {manifest: {id}} = await PluginPackages.installTrial(older)
        const installed = await Promises.tryCatch(PluginPackages.installTrial(newer))
        if (installed.status === "rejected") {return {status: "broken", reason: reasonOf(installed.error)}}
        if (installed.value.manifest.id !== id) {return panic(`The files hold two plugins, ${id} and ${installed.value.manifest.id}`)}
        return run(env, await odplug(env, older, newer), renderOffline, observer)
    }

    const compareWclaps = async (env: ProjectEnv, older: ArrayBuffer, newer: ArrayBuffer, observer: Observer): Promise<Result> => {
        const register = async (archive: ArrayBuffer) => {
            const url = await WclapStorage.urlFor(archive)
            await WclapBundles.register(url, archive)
            return {url, plugins: await WclapDescriber.describe(url)}
        }
        const {url, plugins} = await register(older)
        const registered = await Promises.tryCatch(register(newer))
        if (registered.status === "rejected") {return {status: "broken", reason: reasonOf(registered.error)}}
        const {url: target, plugins: remaining} = registered.value
        const results: Array<Result> = []
        for (const info of plugins) {
            results.push(remaining.some(({clapId}) => clapId === info.clapId)
                ? await run(env, await wclapPlugin(env, url, target, info), renderOffline, observer)
                : {status: "broken", reason: `${info.name} is gone`})
        }
        return results.find(({status}) => status === "broken") ?? results.find(({status}) => status !== "same") ?? {status: "same"}
    }

    export const compare = (env: ProjectEnv, format: Format, older: ArrayBuffer, newer: ArrayBuffer,
                            observer: Observer = Unobserved): Promise<Result> =>
        format === "wclap" ? compareWclaps(env, older, newer, observer) : compareOdplugs(env, older, newer, observer)
}
