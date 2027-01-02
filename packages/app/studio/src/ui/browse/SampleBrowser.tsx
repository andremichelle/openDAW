import css from "./SampleBrowser.sass?inline"
import {Arrays, Bytes, DefaultObservableValue, int, Lifecycle, MutableObservableOption, TimeSpan} from "@opendaw/lib-std"
import {createElement, LocalLink} from "@opendaw/lib-jsx"
import {Html} from "@opendaw/lib-dom"
import {Promises} from "@opendaw/lib-runtime"
import {SampleStorage} from "@opendaw/studio-core"
import {OpenSampleAPI} from "@/opendaw-api"
import {CommunitySampleAPI} from "@/community/CommunitySampleAPI"
import {StudioService} from "@/service/StudioService.ts"
import {SampleView} from "@/ui/browse/SampleView"
import {AssetLocation} from "@/ui/browse/AssetLocation"
import {HTMLSelection} from "@/ui/HTMLSelection"
import {SampleSelection} from "@/ui/browse/SampleSelection"
import {Button, NumberInput} from "@opendaw/plugin-ui"
import {Colors, IconSymbol} from "@opendaw/studio-enums"
import {Icon} from "@/ui/components/Icon"
import {RecordSampleDialog} from "@/ui/recording/RecordSampleDialog"
import {RecordingTake} from "@/ui/recording/RecordingTake"
import {ResourceBrowser} from "@/ui/browse/ResourceBrowser"
import {Sample, SampleOrigin} from "@opendaw/studio-adapters"
import {SampleIndex, SampleIndexFolder} from "@/opendaw-api/SampleIndex"
import {ResourceBrowserConfig} from "@/ui/browse/ResourceBrowserConfig"
import {ResourceFolder} from "@/ui/browse/ResourceFolder"
import {LocalTree} from "@/ui/browse/LocalTree"
import {TutorialTargets} from "@/tutorial/TutorialTargets"
import {StorageInspector} from "@/storage/StorageInspector"

const className = Html.adoptStyleSheet(css, "Samples")

const toResourceFolder = (origin: Sample["origin"]) => (folder: SampleIndexFolder): ResourceFolder<Sample> => ({
    name: folder.name,
    folders: folder.folders?.map(toResourceFolder(origin)) ?? [],
    items: folder.samples?.map(SampleIndex.withOrigin(origin)) ?? []
})

type Construct = {
    lifecycle: Lifecycle
    service: StudioService
    background?: boolean
    fontSize?: string // em
}

const communityFolders = async (): Promise<ReadonlyArray<ResourceFolder<Sample>>> => {
    const {status, value, error} = await Promises.tryCatch(Promises.timeout(CommunitySampleAPI.get().tree(), CommunityWait))
    if (status === "resolved") {return value.folders.map(toResourceFolder("community"))}
    console.warn("Community samples", error)
    return Arrays.empty()
}

const location = new DefaultObservableValue(AssetLocation.OpenDAW)
const LicenseNote = "Royalty-free, not licensed for redistribution. Folders with @ are from the Community, licences on opendaw.community"
const CommunityWait = TimeSpan.seconds(3)
const expandedKeys = new Set<string>()

export const SampleBrowser = ({lifecycle, service, background, fontSize}: Construct) => {
    const linearVolume = service.samplePlayback.linearVolume
    const storedSize = new MutableObservableOption<int>()
    const measure = (): void => {
        StorageInspector.folderSize(SampleStorage.Folder)
            .then(size => storedSize.wrap(size), () => storedSize.clear())
    }
    const config: ResourceBrowserConfig<Sample> = {
        name: "samples",
        headers: [
            {label: "Name"},
            {label: "Bpm", align: "right"},
            {label: "Sec", align: "right"}
        ],
        // Structure comes from the published index and nowhere else.
        fetchOnline: async () => {
            const [{folders}, community] = await Promise.all([OpenSampleAPI.get().tree(), communityFolders()])
            return {name: "", folders: [...folders.map(toResourceFolder("openDAW")), ...community], items: []}
        },
        includesCommunity: true,
        fetchLocal: async () => {
            const [openDAW, community, local] = await Promise.all([OpenSampleAPI.get().all(),
                CommunitySampleAPI.get().all(),
                SampleStorage.get().list()])
            // a downloaded community sample lists under Community, an own import uploaded there stays here to be deleted
            return Arrays.subtract(local, openDAW, ({uuid: a}, {uuid: b}) => a === b).filter(sample =>
                !SampleOrigin.isOnline(sample.origin) || !community.some(({uuid}) => uuid === sample.uuid))
        },
        fetchLocalTree: () => LocalTree.load(SampleStorage.get().structure, (sample: Sample) => sample.uuid),
        expandedKeys,
        dragType: "sample",
        renderEntry: ({
                          lifecycle: entryLifecycle, service: entryService, selection, item, location: loc, tree,
                          refresh
                      }) => TutorialTargets.offerSample(entryLifecycle, item.uuid, (
            <SampleView
                lifecycle={entryLifecycle}
                service={entryService}
                sampleSelection={selection as SampleSelection}
                playback={entryService.samplePlayback}
                sample={item}
                location={loc}
                tree={tree}
                refresh={refresh}
            />
        )),
        resolveEntryName: (sample: Sample) => sample.name,
        resolveEntryUuid: (sample: Sample) => sample.uuid,
        createSelection: (svc: StudioService, htmlSelection: HTMLSelection) => new SampleSelection(svc, htmlSelection),
        importSignal: "import-sample",
        importGroups: groups => service.sampleService.importGroups(groups),
        estimateImport: files => service.sampleService.estimateImport(files),
        filterAction: ({lifecycle: actionLifecycle}) => (
            <Button lifecycle={actionLifecycle}
                    onClick={() => RecordSampleDialog.open(service).then(recorded => recorded.ifSome(() => {
                        expandedKeys.add(LocalTree.path("", RecordingTake.FolderName))
                        location.setValue(AssetLocation.Local)
                    }), console.warn)}
                    appearance={{color: Colors.red, cursor: "pointer", tooltip: "Record a sample"}}>
                <Icon symbol={IconSymbol.Microphone}/>
            </Button>
        ),
        footer: ({lifecycle: footerLifecycle}) => (
            <div className="footer">
                <span className="license" title={LicenseNote}
                      onInit={element => footerLifecycle.own(location.catchupAndSubscribe(owner =>
                          element.classList.toggle("hidden", owner.getValue() === AssetLocation.Local)))}>{LicenseNote}</span>
                <LocalLink href="/storage" className="stored">
                    <span onInit={element => footerLifecycle.own(storedSize.catchupAndSubscribe(option =>
                        element.textContent = option.match({
                            none: () => "Storage",
                            some: size => `Locally stored samples: ${Bytes.toString(size)}`
                        })))}/>
                </LocalLink>
                <label>Volume:</label>
                <NumberInput lifecycle={footerLifecycle} maxChars={3} step={1} model={linearVolume}/>
                <label>dB</label>
            </div>
        ),
        onCreate: (list, search) => TutorialTargets.offer(lifecycle, TutorialTargets.sampleBrowser, {list, search, location}),
        onReload: () => {
            service.samplePlayback.eject()
            measure()
        },
        onTerminate: () => service.samplePlayback.eject()
    }
    return (
        <ResourceBrowser
            lifecycle={lifecycle}
            service={service}
            config={config}
            className={className}
            background={background}
            fontSize={fontSize}
            location={location}
        />
    )
}