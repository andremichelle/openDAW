import {Arrays, asInstanceOf, Bytes, Errors, int, isDefined, Option, Optional, Procedure, StringComparator, UUID} from "@opendaw/lib-std"
import {Box, InstrumentDeviceSchemaBox} from "@opendaw/lib-box"
import {IconSymbol} from "@opendaw/studio-enums"
import {WclapDeviceBox, WclapInstrumentBox, WclapMidiEffectBox} from "@opendaw/studio-boxes"
import {InstrumentFactories, InstrumentFactory, PluginCatalogue, PluginEditorContext, PluginManifest, PresetDecoder, ScriptCompiler, Soundfont} from "@opendaw/studio-adapters"
import {EffectFactories, EffectFactory, PresetEntry, Project, SampleStorage, SoundfontStorage, WclapBoxes, WclapStates,
    PluginFactories, PluginLoader, PluginPackages, WclapStorage} from "@opendaw/studio-core"
import {OpenSoundfontAPI} from "@/opendaw-api"
import type {StudioService} from "@/service/StudioService"
import {CommunityAPI} from "@/opendaw-api/CommunityAPI"
import {CommunityScript} from "@/opendaw-api/CommunityIndex"
import {OdplugIndexEntry} from "@/opendaw-api/OdplugIndex"
import {CommunityConnection} from "@/community/CommunityConnection"
import {CommunityScriptAPI} from "@/community/CommunityScriptAPI"
import {CommunityScriptIndex} from "@/community/CommunityScriptIndex"
import {WclapDescriber} from "@/service/WclapDescriber"
import {deviceKeyOf} from "@/ui/browse/PresetService"
import {PresetApplication} from "@/ui/browse/PresetApplication"
import {DeviceSlot} from "@/ui/browse/DeviceSlot"
import {DeviceTags} from "@/ui/browse/DeviceTags"
import {SpotlightCreate} from "@/ui/spotlight/SpotlightCreate"
import {PluginInstalls} from "@/ui/plugins/PluginInstalls"
import {ScriptCompilers} from "@/ui/devices/ScriptCompilers"

// a device, preset, script or plugin applied at a slot: `apply` runs inside an unmarked modify, `settle` after it
export interface DeviceCandidate {
    readonly offersTimeline: boolean
    apply(project: Project, slot: DeviceSlot, keepTimeline: boolean): boolean
    settle(service: StudioService): Promise<void>
}

export type DeviceEntryKind = "device" | "user-preset" | "stock-preset" | "community-preset" | "script" | "community-script" | "wclap"
    | "soundfont" | "community-plugin"

export type DeviceFact = { readonly label: string, readonly value: string, readonly href?: string }

export type DeviceBundle = "rack" | "chain"

export type DeviceDownload = { readonly size: number, readonly stored: () => Promise<boolean> }

export type DeviceEntry = {
    readonly key: string
    readonly kind: DeviceEntryKind
    readonly local: boolean
    readonly name: string
    readonly brief: string
    readonly caption: string
    readonly description: string
    readonly icon: IconSymbol
    readonly iconUrl: Option<string>
    readonly deviceKey: string
    readonly facts: ReadonlyArray<DeviceFact>
    readonly tags: ReadonlyArray<string>
    readonly preset: Option<PresetEntry>
    readonly bundle: Option<DeviceBundle>
    readonly download: Option<DeviceDownload>
    readonly prepare: () => Promise<DeviceCandidate>
}

export namespace DeviceCatalog {
    export const DownloadThreshold = 500 * 1024

    // an unknown size (0) counts as large
    export const isLarge = (entry: DeviceEntry): boolean =>
        entry.download.mapOr(({size}) => size === 0 || size >= DownloadThreshold, false)

    // above the auto load limit in MB a download waits for Load, 0 loads everything at once
    export const exceedsLimit = (entry: DeviceEntry, limitMegabytes: number): boolean =>
        limitMegabytes > 0 && entry.download.mapOr(({size}) => size === 0 || size > limitMegabytes * 1024 * 1024, false)

    export type Sources = {
        readonly presets: ReadonlyArray<PresetEntry>
        readonly scripts: ReadonlyArray<CommunityScript>
        // the openDAW Community's device scripts, while this studio is connected to it
        readonly communityScripts: ReadonlyArray<CommunityScriptIndex.Entry>
        readonly wclaps: ReadonlyArray<SpotlightCreate.Wclap>
        // the odPlugs shared on the openDAW Community that are not installed when the browser opens
        readonly odplugs: ReadonlyArray<OdplugIndexEntry>
        readonly soundfonts: ReadonlyArray<SoundfontSource>
    }

    export type SoundfontSource = { readonly soundfont: Soundfont, readonly local: boolean, readonly stored: boolean }

    // the openDAW library plus what was imported on this device
    export const loadSoundfonts = async (): Promise<ReadonlyArray<SoundfontSource>> => {
        const [cloud, stored] = await Promise.all([
            OpenSoundfontAPI.get().all().catch((reason: unknown) => {
                console.warn(reason)
                return []
            }),
            SoundfontStorage.get().list().catch((reason: unknown) => {
                console.warn(reason)
                return []
            })
        ])
        return [
            ...cloud.map(soundfont => ({soundfont, local: false, stored: stored.some(({uuid}) => uuid === soundfont.uuid)})),
            ...Arrays.subtract(stored, cloud, ({uuid: a}, {uuid: b}) => a === b).map(soundfont => ({soundfont, local: true, stored: true}))
        ]
    }

    type Stock = {
        readonly key: string
        readonly name: string
        readonly icon: IconSymbol
        readonly iconUrl: Option<string>
        readonly brief: string
        readonly description: string
        readonly kindLabel: string
        readonly boxNames: ReadonlyArray<string> // the box types it creates, their plugins load first
        readonly apply: (project: Project, slot: DeviceSlot) => Option<Box>
    }

    export const rankOf: Readonly<Record<DeviceEntryKind, int>> = {
        "device": 0, "user-preset": 1, "stock-preset": 2, "community-preset": 3, "script": 4, "community-script": 4, "wclap": 5,
        "soundfont": 6, "community-plugin": 7
    }

    export const compare = (left: DeviceEntry, right: DeviceEntry): int => {
        const stock = Number(right.kind === "device") - Number(left.kind === "device")
        if (stock !== 0) {return stock}
        const order = StringComparator(left.name.toLowerCase(), right.name.toLowerCase())
        return order !== 0 ? order : rankOf[left.kind] - rankOf[right.kind]
    }

    const effectStock = (key: string, factory: EffectFactory, kindLabel: string): Stock => ({
        key, name: factory.defaultName, icon: factory.defaultIcon,
        iconUrl: factory.external ? Option.wrap("/images/tone3000.svg") : Option.None,
        brief: factory.briefDescription, description: factory.description, kindLabel, boxNames: [factory.boxName],
        apply: (project, slot) => DeviceSlot.placeEffect(slot, (field, index) => project.api.insertEffect(field, factory, index))
    })

    // a plugin installed from an .odplug, keyed apart from the stock keys; none where the slot takes no such device
    const addedStockOf = (slot: DeviceSlot, manifest: PluginManifest): Option<Stock> => {
        if (manifest.kind !== DeviceSlot.categoryOf(slot)) {return Option.None}
        const key = PluginInstalls.deviceKeyOf(manifest.id)
        if (manifest.kind !== "instrument") {return Option.wrap(effectStock(key, PluginFactories.effect(manifest), "Plugin"))}
        const factory = PluginFactories.instrument(manifest)
        return DeviceSlot.acceptsInstrument(slot, factory) ? Option.wrap({
            key, name: factory.defaultName, icon: factory.defaultIcon, iconUrl: Option.None,
            brief: factory.briefDescription, description: factory.description, kindLabel: "Plugin",
            boxNames: [manifest.boxType], apply: (project, slot) => DeviceSlot.placeInstrument(project, slot, factory)
        }) : Option.None
    }

    const addedFor = (slot: DeviceSlot): ReadonlyArray<Stock> =>
        PluginCatalogue.added.flatMap(manifest => addedStockOf(slot, manifest).mapOr(stock => [stock], []))

    const stocksFor = (slot: DeviceSlot): ReadonlyArray<Stock> => [...stockDevicesFor(slot), ...addedFor(slot)]

    const stockDevicesFor = (slot: DeviceSlot): ReadonlyArray<Stock> => {
        switch (DeviceSlot.categoryOf(slot)) {
            case "audio-effect":
                return Object.entries(EffectFactories.AudioNamed).map(([key, factory]) => effectStock(key, factory, "Stock audio effect"))
            case "midi-effect":
                return Object.entries(EffectFactories.MidiNamed).map(([key, factory]) => effectStock(key, factory, "Stock MIDI effect"))
            case "instrument":
                return InstrumentFactories.sorted()
                    .filter(([_key, factory]) => DeviceSlot.acceptsInstrument(slot, factory))
                    .map(([key, factory]) => ({
                        key, name: factory.defaultName, icon: factory.defaultIcon, iconUrl: Option.None,
                        brief: factory.briefDescription, description: factory.description, kindLabel: "Stock instrument",
                        boxNames: [],
                        apply: (project, slot) => DeviceSlot.placeInstrument(project, slot, factory)
                    }))
        }
    }

    const plainCandidate = (apply: (project: Project, slot: DeviceSlot) => boolean): DeviceCandidate => ({
        offersTimeline: false,
        apply: (project, slot) => apply(project, slot),
        settle: () => Promise.resolve()
    })

    const deviceEntry = (stock: Stock): DeviceEntry => ({
        key: `device:${stock.key}`, kind: "device", local: false, name: stock.name, brief: stock.brief,
        caption: stock.kindLabel, description: stock.description, icon: stock.icon, iconUrl: stock.iconUrl,
        deviceKey: stock.key, facts: [], tags: DeviceTags.of(stock.key), preset: Option.None, bundle: Option.None,
        download: Option.None,
        prepare: () => PluginLoader.ensure(PluginLoader.idsOf(stock.boxNames))
            .then(() => plainCandidate((project, slot) => stock.apply(project, slot).nonEmpty()))
    })

    type PresetLook = {
        readonly caption: string
        readonly icon: IconSymbol
        readonly iconUrl: Option<string>
        readonly deviceKey: string
        readonly facts: ReadonlyArray<DeviceFact>
        readonly tags: ReadonlyArray<string>
        readonly bundle: Option<DeviceBundle>
        readonly apply: (project: Project, slot: DeviceSlot, bytes: ArrayBuffer, keepTimeline: boolean) => boolean
    }

    const SourceCaption: Record<PresetEntry["source"], string> = {user: "User", stock: "Stock", community: "Community"}

    const presetEntryWith = (slot: DeviceSlot, entry: PresetEntry, look: PresetLook): DeviceEntry => {
        const user = entry.source === "user"
        return {
            key: `preset:${entry.source}:${entry.uuid}`, kind: `${entry.source}-preset`, local: user,
            name: entry.name, brief: entry.description, caption: `${SourceCaption[entry.source]} ${look.caption}`,
            description: entry.description, icon: look.icon, iconUrl: look.iconUrl, deviceKey: look.deviceKey,
            facts: [...downloadFacts(entry), ...creditFacts(entry), ...look.facts, ...folderFacts(entry)], tags: [...(entry.tags ?? []), ...look.tags],
            preset: Option.wrap(entry), bundle: look.bundle, download: presetDownload(entry),
            prepare: async () => {
                const bytes = await PresetApplication.fetchBytes(entry.uuid, entry.source)
                return {
                    offersTimeline: DeviceSlot.hasTimeline(slot) && PresetDecoder.peekHasTimeline(bytes),
                    apply: (project, slot, keepTimeline) => look.apply(project, slot, bytes, keepTimeline),
                    settle: async service => service.project.loadScriptDevices()
                }
            }
        }
    }

    const creditFacts = ({author, authorUrl, license, credits}: PresetEntry): ReadonlyArray<DeviceFact> => [
        ...(isDefined(author) ? [{label: "Author", value: author, href: authorUrl}] : []),
        ...(isDefined(license) ? [{label: "License", value: license}] : []),
        ...(isDefined(credits) ? [{label: "Credits", value: credits}] : [])
    ]

    const folderFacts = ({folder}: PresetEntry): ReadonlyArray<DeviceFact> =>
        isDefined(folder) ? [{label: "Folder", value: folder}] : []

    const downloadFacts = ({download}: PresetEntry): ReadonlyArray<DeviceFact> =>
        isDefined(download) ? [{label: "Size", value: download.size > 0 ? Bytes.toString(download.size) : "-"}] : []

    // stored once every file it plays is in the local storage
    const presetDownload = ({download}: PresetEntry): Option<DeviceDownload> =>
        Option.wrap(download).map(({samples, soundfonts, size}) => ({
            size,
            stored: async () => {
                const sampleStored = await Promise.all(samples.map(uuid => SampleStorage.get().exists(UUID.parse(uuid))))
                if (sampleStored.includes(false)) {return false}
                if (soundfonts.length === 0) {return true}
                const stored = await SoundfontStorage.get().list()
                return soundfonts.every(uuid => stored.some(soundfont => soundfont.uuid === uuid))
            }
        }))

    const timelineFact = (entry: PresetEntry): DeviceFact =>
        ({label: "Timeline", value: entry.hasTimeline === true ? "Included" : "None"})

    const presetEntry = (slot: DeviceSlot, entry: PresetEntry, stock: Stock): DeviceEntry =>
        presetEntryWith(slot, entry, {
            caption: `preset for ${stock.name}`, icon: stock.icon, iconUrl: stock.iconUrl, deviceKey: stock.key,
            facts: [{label: "Device", value: stock.name}], tags: Arrays.empty(), bundle: Option.None,
            apply: (project, slot, bytes, keepTimeline) =>
                DeviceSlot.placePreset(project, slot, bytes, deviceKeyOf(entry), keepTimeline)
        })

    const rackEntry = (slot: DeviceSlot, entry: PresetEntry, instrument: InstrumentFactory): DeviceEntry =>
        presetEntryWith(slot, entry, {
            caption: `rack with ${instrument.defaultName}`, icon: instrument.defaultIcon, iconUrl: Option.None,
            deviceKey: deviceKeyOf(entry), facts: [{label: "Instrument", value: instrument.defaultName}, timelineFact(entry)],
            tags: ["rack"], bundle: Option.wrap("rack"), apply: DeviceSlot.placeRack
        })

    const chainEntry = (slot: DeviceSlot, entry: PresetEntry, label: string): DeviceEntry =>
        presetEntryWith(slot, entry, {
            caption: `${label} chain`, icon: IconSymbol.Chain, iconUrl: Option.None, deviceKey: "",
            facts: [], tags: ["chain"], bundle: Option.wrap("chain"),
            apply: (project, slot, bytes, keepTimeline) => DeviceSlot.placePreset(project, slot, bytes, "", keepTimeline)
        })

    const scriptEntry = (script: CommunityScript, target: SpotlightCreate.ScriptTarget, host: Stock): DeviceEntry => ({
        key: `script:${script.uuid}`, kind: "script", local: false, name: script.name, brief: script.description,
        caption: `Commons script for ${host.name}`, description: script.description, icon: host.icon,
        iconUrl: host.iconUrl, deviceKey: host.key,
        facts: [{label: "Author", value: script.author.name}, {label: "License", value: script.license}],
        tags: script.tags, preset: Option.None, bundle: Option.None, download: Option.None,
        prepare: async () => {
            const source = await CommunityAPI.get().loadSource(script)
            const compiler = ScriptCompiler.create(ScriptCompilers[SpotlightCreate.scriptConfigs[target]])
            const userCode = compiler.stripHeader(source)
            const created: { box: Option<ScriptCompiler.ScriptDeviceBox> } = {box: Option.None}
            return {
                offersTimeline: false,
                apply: (project, slot) => {
                    created.box = host.apply(project, slot).map(box => box as ScriptCompiler.ScriptDeviceBox)
                    created.box.ifSome(box => box.code.setValue(userCode))
                    return created.box.nonEmpty()
                },
                settle: service => created.box.match({
                    none: () => Promise.resolve(),
                    some: box => compiler.compile(service.audioContext, service.project.editing, box, userCode, true)
                })
            }
        }
    })

    // the list's one line: the description's first sentence, the vendor while the catalogue has none
    const firstSentence = (text: string): string => text.match(/^.*?[.!?](?=\s|$)/)?.[0] ?? text

    const wclapEntry = (wclap: SpotlightCreate.Wclap, kind: WclapDescriber.Kind): DeviceEntry => ({
        key: `wclap:${wclap.id}:${wclap.info.clapId}`, kind: "wclap", local: wclap.local, name: wclap.name,
        brief: wclap.description.length > 0 ? firstSentence(wclap.description) : wclap.info.vendor,
        caption: `WebCLAP ${kind === "instrument" ? "instrument" : kind === "note-effect" ? "note effect" : "audio effect"} by ${wclap.info.vendor}`,
        description: wclap.description, icon: IconSymbol.WebClap, iconUrl: Option.None, deviceKey: kind === "note-effect" ? "WclapMidi" : "Wclap",
        facts: [
            {label: "Vendor", value: wclap.info.vendor},
            {label: "License", value: wclap.license.length > 0 ? wclap.license : "-"},
            {label: "Size", value: wclap.size > 0 ? Bytes.toString(wclap.size) : "-"},
            {label: "Stored", value: wclap.local ? "On this device" : "openDAW cloud"}
        ],
        // openDAW's own features (the device panel, its width) are for the studio, not tags
        tags: wclap.info.features.filter(feature => !feature.startsWith("opendaw:")), preset: Option.None, bundle: Option.None,
        download: wclap.local ? Option.None : Option.wrap({size: wclap.size, stored: () => WclapStorage.exists(wclap.id)}),
        prepare: async () => {
            const url = await SpotlightCreate.storeWclap(wclap)
            const {clapId, name} = wclap.info
            return plainCandidate((project, slot) => {
                const box: Option<WclapBoxes.Any> = kind === "instrument"
                    ? DeviceSlot.placeInstrument(project, slot, InstrumentFactories.Wclap)
                        .map(box => asInstanceOf(box, WclapInstrumentBox))
                    : kind === "note-effect"
                        ? DeviceSlot.placeEffect(slot, (field, index) =>
                            project.api.insertEffect(field, EffectFactories.MidiNamed.WclapMidi, index))
                            .map(box => asInstanceOf(box, WclapMidiEffectBox))
                        : DeviceSlot.placeEffect(slot, (field, index) =>
                            project.api.insertEffect(field, EffectFactories.AudioNamed.Wclap, index))
                            .map(box => asInstanceOf(box, WclapDeviceBox))
                box.ifSome(box => {
                    box.url.setValue(url)
                    box.clapId.setValue(clapId)
                    WclapStates.name(project, box, undefined, name)
                })
                return box.nonEmpty()
            })
        }
    })

    const soundfontEntry = ({soundfont, local, stored}: SoundfontSource, player: Stock): DeviceEntry => ({
        key: `soundfont:${soundfont.uuid}`, kind: "soundfont", local, name: soundfont.name,
        brief: local ? "Imported soundfont" : "Soundfont from openDAW", caption: `Soundfont for ${player.name}`,
        description: "", icon: player.icon, iconUrl: Option.None, deviceKey: player.key,
        facts: [
            {label: "Size", value: Bytes.toString(soundfont.size)},
            {label: "License", value: soundfont.license.length > 0 ? soundfont.license : "-"},
            {label: "Stored", value: local ? "On this device" : "openDAW cloud"}
        ],
        tags: ["soundfont"], preset: Option.None, bundle: Option.None,
        download: stored ? Option.None : Option.wrap({size: soundfont.size, stored: () => Promise.resolve(false)}),
        // the preset is chosen and its samples stored once, every pick of the entry then only applies them
        prepare: async () => {
            const created: { box: Option<InstrumentDeviceSchemaBox> } = {box: Option.None}
            const prepared: { value: Option<Promise<Option<Procedure<PluginEditorContext>>>> } = {value: Option.None}
            return {
                offersTimeline: false,
                apply: (project, slot) => {
                    const factory: Optional<InstrumentFactory> = Object.entries(InstrumentFactories.Named)
                        .find(([key]) => key === player.key)?.[1]
                    created.box = isDefined(factory) ? DeviceSlot.placeInstrument(project, slot, factory)
                        .map(box => asInstanceOf(box, InstrumentDeviceSchemaBox)) : Option.None
                    return created.box.nonEmpty()
                },
                settle: async service => {
                    const {PluginImports} = await import("@/ui/plugins/PluginImports")
                    if (prepared.value.isEmpty()) {prepared.value = Option.wrap(PluginImports.prepare(service, soundfont, false))}
                    const result = await prepared.value.unwrap()
                    const {project} = service
                    created.box.ifSome(box => result.ifSome(procedure => {
                        if (box.isAttached()) {project.editing.modify(() => PluginImports.apply(service, box, procedure), false)}
                    }))
                }
            }
        }
    })

    // a script published on the openDAW Community, loaded with the connection's token when applied
    const communityScriptEntry = (script: CommunityScriptIndex.Entry, target: SpotlightCreate.ScriptTarget, host: Stock): DeviceEntry => ({
        key: `community-script:${script.id}`, kind: "community-script", local: false, name: script.name, brief: script.description,
        caption: `Community script for ${host.name}`, description: script.description, icon: host.icon,
        iconUrl: host.iconUrl, deviceKey: host.key,
        facts: [
            {label: "Author", value: script.author.displayName, href: script.profile},
            {label: "Likes", value: String(script.likeCount)},
            {label: "Published", value: new Date(script.published).toLocaleDateString(undefined, {year: "numeric", month: "short", day: "numeric"})}
        ],
        tags: [], preset: Option.None, bundle: Option.None, download: Option.None,
        prepare: async () => {
            const source = await CommunityScriptAPI.get().loadSource(script, CommunityConnection.current.unwrapOrNull())
            const compiler = ScriptCompiler.create(ScriptCompilers[SpotlightCreate.scriptConfigs[target]])
            const userCode = compiler.stripHeader(source)
            const created: { box: Option<ScriptCompiler.ScriptDeviceBox> } = {box: Option.None}
            return {
                offersTimeline: false,
                apply: (project, slot) => {
                    created.box = host.apply(project, slot).map(box => box as ScriptCompiler.ScriptDeviceBox)
                    created.box.ifSome(box => box.code.setValue(userCode))
                    return created.box.nonEmpty()
                },
                settle: service => created.box.match({
                    none: () => Promise.resolve(),
                    some: box => compiler.compile(service.audioContext, service.project.editing, box, userCode, true)
                })
            }
        }
    })

    const CommunityPluginKinds: Record<string, string> = {"instrument": "instrument", "audio-effect": "audio effect", "midi-effect": "MIDI effect"}

    // an odPlug shared on the openDAW Community: picked (or loaded, above the auto load limit) it is installed and its
    // device placed, nothing asked (founder, 2026-12-21)
    const communityPluginEntry = (slot: DeviceSlot, plugin: OdplugIndexEntry): DeviceEntry => ({
        key: `community-plugin:${plugin.uuid}`, kind: "community-plugin", local: false, name: plugin.name,
        brief: plugin.description.length > 0 ? firstSentence(plugin.description) : plugin.vendor,
        caption: `Community ${CommunityPluginKinds[plugin.kind] ?? "plugin"} by ${plugin.vendor}`,
        description: plugin.description, icon: IconSymbol.CommunityFolder, iconUrl: Option.None, deviceKey: PluginInstalls.deviceKeyOf(plugin.id),
        facts: [
            {label: "Author", value: plugin.vendor, href: plugin.url.length > 0 ? plugin.url : undefined},
            {label: "Version", value: plugin.version},
            {label: "License", value: plugin.license.length > 0 ? plugin.license : "-"},
            {label: "Size", value: plugin.size > 0 ? Bytes.toString(plugin.size) : "-"}
        ],
        tags: [], preset: Option.None, bundle: Option.None,
        download: Option.wrap({size: plugin.size, stored: () => Promise.resolve(false)}),
        prepare: async () => {
            const installation = await PluginInstalls.fetchAndInstall(plugin)
            if (installation.type === "next-start") {return Errors.warn(PluginInstalls.nextStartMessage(installation.manifest))}
            const stock = addedStockOf(slot, installation.plugin.manifest)
            if (stock.isEmpty()) {throw new Error(`${plugin.name} is installed, but this slot takes no ${CommunityPluginKinds[plugin.kind] ?? "such device"}.`)}
            const {boxNames, apply} = stock.unwrap()
            await PluginLoader.ensure(PluginLoader.idsOf(boxNames))
            return plainCandidate((project, slot) => apply(project, slot).nonEmpty())
        }
    })

    export const entriesFor = (slot: DeviceSlot, {presets, scripts, communityScripts, wclaps, odplugs, soundfonts}: Sources): ReadonlyArray<DeviceEntry> => {
        const category = DeviceSlot.categoryOf(slot)
        const stocks = stocksFor(slot)
        const stockByKey = new Map(stocks.map(stock => [stock.key, stock]))
        const scriptTarget: SpotlightCreate.ScriptTarget = category === "instrument" ? "apparat" : category === "audio-effect" ? "werkstatt" : "spielwerk"
        const scriptHost = stockByKey.get(SpotlightCreate.scriptConfigs[scriptTarget])
        const wclapKind: WclapDescriber.Kind = category === "instrument" ? "instrument" : category === "audio-effect" ? "audio-effect" : "note-effect"
        const wclapStock = wclapKind === "note-effect" ? "WclapMidi" : "Wclap"
        return [
            ...stocks.map(deviceEntry),
            ...presets
                .filter(entry => entry.category === category)
                .flatMap(entry => {
                    const stock = stockByKey.get(deviceKeyOf(entry))
                    return isDefined(stock) ? [presetEntry(slot, entry, stock)] : []
                }),
            ...presets.flatMap(entry => {
                if (category === "instrument" && entry.category === "audio-unit") {
                    const factory: Optional<InstrumentFactory> = InstrumentFactories.Named[entry.instrument]
                    return isDefined(factory) && DeviceSlot.acceptsRack(slot, factory) ? [rackEntry(slot, entry, factory)] : []
                }
                if (category === "audio-effect" && entry.category === "audio-effect-chain") {return [chainEntry(slot, entry, "audio effect")]}
                if (category === "midi-effect" && entry.category === "midi-effect-chain") {return [chainEntry(slot, entry, "MIDI effect")]}
                return []
            }),
            ...(isDefined(scriptHost)
                ? scripts.filter(script => script.target === scriptTarget).map(script => scriptEntry(script, scriptTarget, scriptHost))
                : []),
            ...(isDefined(scriptHost)
                ? communityScripts.filter(script => script.kind === scriptTarget)
                    .map(script => communityScriptEntry(script, scriptTarget, scriptHost))
                : []),
            ...soundfonts.flatMap(source => {
                const player = PluginPackages.accepting("soundfont").flatMap(({manifest: {key}}) => Option.wrap(stockByKey.get(key)))
                    .unwrapOrUndefined()
                return isDefined(player) ? [soundfontEntry(source, player)] : []
            }),
            ...odplugs.filter(plugin => plugin.kind === category).map(plugin => communityPluginEntry(slot, plugin)),
            ...(stockByKey.has(wclapStock)
                ? wclaps.filter(({info}) => WclapDescriber.kindOf(info) === wclapKind).map(wclap => wclapEntry(wclap, wclapKind))
                : [])
        ].toSorted(compare)
    }
}
