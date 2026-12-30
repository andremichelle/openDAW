import {asDefined, Errors, isAbsent, isDefined, Option, panic, Progress, RuntimeNotifier, SortedSet, Strings, Terminator, UUID} from "@opendaw/lib-std"
import {AudioFileBox, SoundfontFileBox} from "@opendaw/studio-boxes"
import {SampleLoader, SampleLoaderState, SoundfontLoader, SoundfontLoaderState} from "@opendaw/studio-adapters"
import {Promises} from "@opendaw/lib-runtime"
import {Project} from "./Project"
import {ProjectEnv} from "./ProjectEnv"
import {ProjectPaths} from "./ProjectPaths"
import {ProjectProfile} from "./ProjectProfile"
import {ProjectMeta} from "./ProjectMeta"
import {Workers} from "../Workers"
import {SampleStorage} from "../samples"
import type JSZip from "jszip"
import {DefaultSoundfontLoader, SoundfontStorage} from "../soundfont"
import {SamplePeaks} from "@opendaw/lib-fusion"
import {WavFile} from "@opendaw/lib-dsp"
import {ExternalLib} from "../ExternalLib"
import {WclapBoxes, WclapStorage} from "../wclap"
import {PluginPackages, PluginStorage, PluginTravel} from "../plugins"

export namespace ProjectBundle {
    export const encode = async ({uuid, project, meta, cover}: ProjectProfile,
                                 progress: Progress.Handler): Promise<ArrayBuffer> => {
        const {status, value: JSZip, error} = await ExternalLib.JSZip()
        if (status === "rejected") {
            console.warn(error)
            RuntimeNotifier.notify({message: "Could not load JSZip.", icon: "Warning"})
            return Promise.reject(error)
        }
        const assets = await checkAssets(project)
        if (assets.missing.length > 0 && !await approveMissing(assets.missing)) {return Promise.reject(Errors.AbortError)}
        const zip = new JSZip()
        zip.file("version", "1")
        zip.file("uuid", uuid, {binary: true})
        zip.file(ProjectPaths.ProjectFile, project.toArrayBuffer() as ArrayBuffer, {binary: true})
        zip.file(ProjectPaths.ProjectMetaFile, JSON.stringify(meta, null, 2))
        cover.ifSome(buffer => zip.file(ProjectPaths.ProjectCoverFile, buffer, {binary: true}))
        const samples = asDefined(zip.folder("samples"), "Could not create folder samples")
        const soundfonts = asDefined(zip.folder("soundfonts"), "Could not create folder soundfonts")
        const audioFileBoxes = project.boxGraph.boxes().filter(box => box instanceof AudioFileBox)
            .filter(({address: {uuid}}) => !assets.missingFiles.hasKey(uuid))
        const soundfontFileBoxes = project.boxGraph.boxes().filter(box => box instanceof SoundfontFileBox)
            .filter(({address: {uuid}}) => !assets.missingFiles.hasKey(uuid))
        const wclaps = asDefined(zip.folder(WclapStorage.Folder), "Could not create folder wclap")
        // locally imported WebCLAP bundles (`opfs:` urls) travel with the project, public urls are re-fetched
        const localWclapBoxes = project.boxGraph.boxes()
            .filter(WclapBoxes.is)
            .filter(box => WclapStorage.isLocal(box.url.getValue()))
        const wclapIds = Array.from(new Set(localWclapBoxes.map(box => WclapStorage.idOf(box.url.getValue()))))
            .filter(id => assets.archives.has(id))
        const wclapPlugins = (id: string) => Array.from(new Map(localWclapBoxes
            .filter(box => WclapStorage.idOf(box.url.getValue()) === id)
            .map(box => [box.clapId.getValue(), {clapId: box.clapId.getValue(), name: box.label.getValue()}])).values())
        const pluginArchives = assets.plugins.flatMap(({version, archive}) => archive.mapOr(archive => [{version, archive}], []))
        // one version keeps the name older readers know, a second one of the same plugin adds its build
        const pluginFileOf = ({id, build}: PluginStorage.Version, index: number): string =>
            pluginArchives.findIndex(({version}) => version.id === id) === index ? id : `${id}-${build}`
        // a bundle without plugins has no plugins folder, as before plugins travelled
        pluginArchives.forEach(({version, archive}, index) => zip.file(
            `${PluginStorage.Folder}/${pluginFileOf(version, index)}${PluginStorage.Extension}`, archive, {binary: true}))
        const blob = await Promise.all([
            ...wclapIds.map(async id => {
                const archive = asDefined(assets.archives.get(id), "No archive of wclap bundle")
                const folder = asDefined(wclaps.folder(id), "Could not create folder for wclap bundle")
                folder.file(WclapStorage.FileName, archive, {binary: true})
                // names for readers of the bundle (the community lists them), openDAW itself ignores the file
                folder.file(WclapStorage.MetaFileName, JSON.stringify({plugins: wclapPlugins(id)}))
            }),
            ...audioFileBoxes
                .map(async ({address: {uuid}}, index) => {
                    await writeSample(project.sampleManager.getOrCreate(uuid),
                        asDefined(samples.folder(UUID.toString(uuid)), "Could not create folder for sample"))
                    progress(index / audioFileBoxes.length * 0.75)
                }),
            ...soundfontFileBoxes
                .map(async ({address: {uuid}}, index) => {
                    await writeSoundfont(project.soundfontManager.getOrCreate(uuid),
                        asDefined(soundfonts.folder(UUID.toString(uuid)), "Could not create folder for soundfont"))
                    progress(index / soundfontFileBoxes.length * 0.75)
                })
        ]).then(() => zip.generateAsync({
            type: "blob",
            compression: "DEFLATE",
            compressionOptions: {level: 6}
        }))
        progress(1.0)
        return blob.arrayBuffer()
    }

    export const decode = async (env: ProjectEnv,
                                 arrayBuffer: ArrayBuffer,
                                 openProfileUUID?: UUID.Bytes,
                                 remixOf?: string): Promise<ProjectProfile> => {
        const {status, value: JSZip, error} = await ExternalLib.JSZip()
        if (status === "rejected") {
            console.warn(error)
            RuntimeNotifier.notify({message: "Could not load JSZip.", icon: "Warning"})
            return Promise.reject(error)
        }
        const zip = await JSZip.loadAsync(arrayBuffer)
        if (await asDefined(zip.file("version")).async("text") !== "1") {
            return panic("Unknown bundle version")
        }
        const bundleUUID = UUID.validateBytes(await asDefined(zip.file("uuid")).async("uint8array"))
        console.debug(UUID.toString(bundleUUID), openProfileUUID ? UUID.toString(openProfileUUID) : "none")
        if (isAbsent(remixOf) && isDefined(openProfileUUID) && UUID.equals(openProfileUUID, bundleUUID)) {
            return panic("Project is already open")
        }
        console.debug("loading samples...")
        const promises: Array<Promise<void>> = []
        const writeMissing = (root: string, path: string, file: JSZip.JSZipObject): Promise<void> =>
            Workers.Opfs.exists(`${root}/${path}`).then(async present => {
                if (present) {return}
                await Workers.Opfs.write(`${root}/${path}`, new Uint8Array(await file.async("arraybuffer")))
            })
        const pendingArchives: Array<Promise<ArrayBuffer>> = []
        zip.folder(PluginStorage.Folder)?.forEach((path, file) => {
            if (!file.dir && path.endsWith(PluginStorage.Extension)) {pendingArchives.push(file.async("arraybuffer"))}
        })
        const pluginArchives = await Promise.all(pendingArchives)
        await PluginTravel.install(pluginArchives, true)
        const samples = zip.folder("samples")
        if (isDefined(samples)) {
            samples.forEach((path, file) => {
                if (file.dir) {return}
                promises.push(writeMissing(SampleStorage.Folder, path, file))
            })
        }
        const soundfonts = zip.folder("soundfonts")
        if (isDefined(soundfonts)) {
            soundfonts.forEach((path, file) => {
                if (file.dir) {return}
                promises.push(writeMissing(SoundfontStorage.Folder, path, file))
            })
        }
        const wclaps = zip.folder(WclapStorage.Folder)
        if (isDefined(wclaps)) {
            wclaps.forEach((path, file) => {
                const [id, name] = path.split("/")
                if (file.dir || name !== WclapStorage.FileName) {return}
                promises.push(file.async("arraybuffer").then(async archive => {
                    if (await WclapStorage.urlFor(archive) === WclapStorage.urlOf(id)) {await WclapStorage.save(id, archive)}
                }))
            })
        }
        await Promise.all(promises)
        const projectData = await asDefined(zip.file(ProjectPaths.ProjectFile)).async("arraybuffer")
        const project = await Project.loadAnyVersion(env, projectData, await PluginTravel.bindingsOf(pluginArchives))
        const meta = ProjectMeta.fromJSON(JSON.parse(await asDefined(zip.file(ProjectPaths.ProjectMetaFile)).async("text")))
        const coverFile = zip.file(ProjectPaths.ProjectCoverFile)
        const cover: Option<ArrayBuffer> = Option.wrap(await coverFile?.async("arraybuffer"))
        if (isAbsent(remixOf)) {return new ProjectProfile(bundleUUID, project, meta, cover)}
        meta.remixOf = remixOf
        delete meta.radioToken
        return new ProjectProfile(UUID.generate(), project, meta, cover)
    }

    type Assets = {
        readonly missing: ReadonlyArray<string>
        readonly missingFiles: SortedSet<UUID.Bytes, UUID.Bytes>
        readonly archives: ReadonlyMap<string, ArrayBuffer>
        readonly plugins: ReadonlyArray<PluginTravel.Carried>
    }

    // what the project uses and this device cannot load, once every pending load is done
    const checkAssets = async (project: Project): Promise<Assets> => {
        const boxes = project.boxGraph.boxes()
        const files = UUID.newSet<UUID.Bytes>(uuid => uuid)
        const archives = new Map<string, ArrayBuffer>()
        const localWclaps = boxes.filter(WclapBoxes.is).filter(box => WclapStorage.isLocal(box.url.getValue()))
        const wclapNames = new Map(localWclaps.map(box => [WclapStorage.idOf(box.url.getValue()), box.label.getValue()]))
        const fileChecks = boxes
            .filter(box => box instanceof AudioFileBox || box instanceof SoundfontFileBox)
            .map(async box => {
                const {address: {uuid}, fileName} = box
                const loader = box instanceof AudioFileBox
                    ? project.sampleManager.getOrCreate(uuid) : project.soundfontManager.getOrCreate(uuid)
                if (await isAvailable(loader)) {return []}
                files.add(uuid)
                return [fileName.getValue()]
            })
        const wclapChecks = Array.from(wclapNames, async ([id, name]) => {
            const archive = await Promises.tryCatch(WclapStorage.load(WclapStorage.urlOf(id)))
            if (archive.status === "rejected") {return [name]}
            archives.set(id, archive.value)
            return []
        })
        const plugins = await PluginTravel.carry(PluginTravel.versionsUsedBy(boxes.map(({name}) => name)))
        const pluginNames = plugins.filter(({archive}) => archive.isEmpty()).map(({version: {id, build}}) =>
            PluginPackages.byId(`${id}:${build}`).mapOr(({manifest: {name}}) => name, id))
        const names = [...(await Promise.all([...fileChecks, ...wclapChecks])).flat(), ...pluginNames]
        return {missing: Array.from(new Set(names)), missingFiles: files, archives, plugins}
    }

    const approveMissing = (names: ReadonlyArray<string>): Promise<boolean> => RuntimeNotifier.approve({
        headline: "Missing Assets",
        message: `This project uses assets that are not on this device: ${Strings.enumerate(names)}. You can continue without them.`,
        approveText: "Continue without them"
    })

    // false when the file could not be loaded
    const isAvailable = (loader: SampleLoader | SoundfontLoader): Promise<boolean> => {
        const {state: {type}} = loader
        if (type === "loaded" || type === "error") {return Promise.resolve(type === "loaded")}
        const {promise, resolve} = Promise.withResolvers<boolean>()
        const terminator = new Terminator()
        const settle = (available: boolean) => {
            terminator.terminate()
            resolve(available)
        }
        const observer = ({type}: SampleLoaderState | SoundfontLoaderState) => {
            if (type === "loaded") {settle(true)} else if (type === "error") {settle(false)}
        }
        terminator.own(loader.subscribe(observer))
        return promise
    }

    const writeSample = async (loader: SampleLoader, zip: JSZip): Promise<void> => {
        const path = `${SampleStorage.Folder}/${UUID.toString(loader.uuid)}`
        const meta = await Promises.tryCatch(Workers.Opfs.read(`${path}/meta.json`))
        if (meta.status === "resolved") {
            zip.file("audio.wav", await SampleStorage.get().readAudio(loader.uuid), {binary: true})
            zip.file("peaks.bin", await Workers.Opfs.read(`${path}/peaks.bin`), {binary: true})
            zip.file("meta.json", meta.value)
            return
        }
        const audio = loader.data.unwrap(`Sample ${UUID.toString(loader.uuid)} is neither stored nor loaded`)
        const peaks = await Workers.Peak.generateAsync(Progress.Empty, SamplePeaks.findBestFit(audio.numberOfFrames),
            audio.frames, audio.numberOfFrames, audio.numberOfChannels) as ArrayBuffer
        zip.file("audio.wav", WavFile.encodeFloats(audio), {binary: true})
        zip.file("peaks.bin", peaks, {binary: true})
        zip.file("meta.json", JSON.stringify(loader.meta.unwrap("Sample has no meta")))
    }

    const writeSoundfont = async (loader: SoundfontLoader, zip: JSZip): Promise<void> => {
        const path = `${SoundfontStorage.Folder}/${UUID.toString(loader.uuid)}`
        const meta = await Promises.tryCatch(Workers.Opfs.read(`${path}/meta.json`))
        if (meta.status === "resolved") {
            zip.file("soundfont.sf2", await Workers.Opfs.read(`${path}/soundfont.sf2`), {binary: true})
            zip.file("meta.json", meta.value)
            return
        }
        if (!(loader instanceof DefaultSoundfontLoader)) {throw meta.error}
        zip.file("soundfont.sf2", loader.file.unwrap(`Soundfont ${UUID.toString(loader.uuid)} is neither stored nor loaded`),
            {binary: true})
        zip.file("meta.json", JSON.stringify(loader.meta.unwrap("Soundfont has no meta")))
    }
}
