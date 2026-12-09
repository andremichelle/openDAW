import {Arrays, Lazy, Option, panic, Procedure, TimeSpan, unitValue, UUID} from "@opendaw/lib-std"
import {network, Promises} from "@opendaw/lib-runtime"
import {AudioData, WavFile} from "@opendaw/lib-dsp"
import {Sample, SampleMetaData} from "@opendaw/studio-adapters"
import {SampleAPI} from "@opendaw/studio-core"
import {SampleIndex} from "@/opendaw-api/SampleIndex"
import {CommunityLink} from "@/community/CommunityLink"

export class CommunitySampleAPI implements SampleAPI {
    static readonly Root = import.meta.env.DEV ? CommunityLink.DevOrigin : CommunityLink.ReleaseOrigin
    static readonly IndexFile = `${CommunitySampleAPI.Root}/api/samples/index.json`
    static readonly Timeout = TimeSpan.seconds(10)

    static fileOf(uuid: string): string {return `${CommunitySampleAPI.Root}/api/samples/audio/${uuid}.wav`}

    @Lazy
    static get(): CommunitySampleAPI {return new CommunitySampleAPI()}

    readonly #memoized: () => Promise<SampleIndex>
    readonly #known: Set<string>

    private constructor() {
        this.#known = new Set()
        this.#memoized = Promises.memoizeAsync(() => network
            .limitFetch(CommunitySampleAPI.IndexFile, {signal: AbortSignal.timeout(CommunitySampleAPI.Timeout.millis())})
            .then(response => response.ok ? response.json() : panic(`${response.status} ${response.statusText}`))
            .then(json => {
                const index = SampleIndex.schema.parse(json)
                this.#known.clear()
                SampleIndex.flatten(index, "community").forEach(({uuid}) => this.#known.add(uuid))
                return index
            }), TimeSpan.minutes(1))
    }

    isKnown(uuid: string): boolean {return this.#known.has(uuid)}

    async tree(): Promise<SampleIndex> {return this.#memoized()}

    async all(): Promise<ReadonlyArray<Sample>> {
        const result = await Promises.tryCatch(this.#memoized())
        if (result.status === "resolved") {return SampleIndex.flatten(result.value, "community")}
        console.warn(`Community samples unavailable: ${result.error}`)
        return Arrays.empty()
    }

    async find(uuid: string): Promise<Option<Sample>> {
        return Option.wrap((await this.all()).find(sample => sample.uuid === uuid))
    }

    async get(uuid: UUID.Bytes): Promise<Sample> {
        const uuidAsString = UUID.toString(uuid)
        return (await this.find(uuidAsString)).unwrap(`Community sample not found: ${uuidAsString}`)
    }

    async load(uuid: UUID.Bytes, progress: Procedure<unitValue>): Promise<[AudioData, Sample]> {
        const {uuid: uuidAsString, name, bpm} = await this.get(uuid)
        const response = await Promises.retry(() => network.limitFetch(CommunitySampleAPI.fileOf(uuidAsString)))
        if (!response.ok) {return panic(`Failed to fetch community sample ${uuidAsString}: ${response.status}`)}
        const audioData = WavFile.decodeFloats(await network.progress(progress)(response).arrayBuffer())
        const sample: Sample = {
            uuid: uuidAsString, name, bpm, origin: "community",
            duration: audioData.numberOfFrames / audioData.sampleRate, sample_rate: audioData.sampleRate
        }
        return [audioData, sample]
    }

    async upload(_arrayBuffer: ArrayBuffer, _metaData: SampleMetaData): Promise<void> {
        return panic("Community samples are uploaded on the community website")
    }

    allowsUpload(): boolean {return false}
}
