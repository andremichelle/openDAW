import {isInstanceOf, Option, RuntimeNotification, RuntimeNotifier, tryCatch, UUID} from "@opendaw/lib-std"
import {Promises} from "@opendaw/lib-runtime"
import {BoxGraph} from "@opendaw/lib-box"
import {AudioFileBox, BoxIO, SoundfontFileBox} from "@opendaw/studio-boxes"
import {PluginResolver} from "@opendaw/studio-adapters"
import {PresetMeta} from "@opendaw/studio-core"
import {OpenSampleAPI, OpenSoundfontAPI} from "@/opendaw-api"
import {CommunityLink} from "@/community/CommunityLink"
import {CommunitySampleAPI} from "@/community/CommunitySampleAPI"

// Share on the community… (the community's plans/21-presets.md): a preset may use only what everyone can load, the
// samples of openDAW's cloud or the community and openDAW's cloud soundfonts. The studio checks that first, then
// sends the file with the connection's token; the community checks it again and answers with a draft to finish there.
export namespace CommunityPresetShare {
    export type Asset = { readonly kind: "sample" | "soundfont", readonly uuid: UUID.String, readonly name: string }

    // the samples and soundfonts a preset plays, read from its box graph (after its 8-byte header)
    export const assetsOf = (bytes: ArrayBuffer): ReadonlyArray<Asset> => assetsOfGraph(bytes.slice(8))

    // the samples and soundfonts a box graph uses (a preset's, a template's: CommunityTemplateShare)
    export const assetsOfGraph = (graphBytes: ArrayBuffer): ReadonlyArray<Asset> => {
        PluginResolver.resolveOffline(graphBytes)
        const graph = new BoxGraph<BoxIO.TypeMap>(Option.wrap(BoxIO.create))
        graph.fromArrayBuffer(graphBytes, false)
        return graph.boxes().flatMap((box): ReadonlyArray<Asset> => {
            const uuid = UUID.toString(box.address.uuid)
            if (isInstanceOf(box, AudioFileBox)) {return [{kind: "sample", uuid, name: box.fileName.getValue() || uuid}]}
            if (isInstanceOf(box, SoundfontFileBox)) {return [{kind: "soundfont", uuid, name: box.fileName.getValue() || uuid}]}
            return []
        })
    }

    // the assets nobody else could load: samples neither in openDAW's cloud nor on the community, soundfonts not in
    // openDAW's cloud
    export const missing = (assets: ReadonlyArray<Asset>,
                            known: { samples: ReadonlySet<string>, soundfonts: ReadonlySet<string> }): ReadonlyArray<Asset> =>
        assets.filter(({kind, uuid}) => !(kind === "sample" ? known.samples : known.soundfonts).has(uuid))

    // the words for a refused preset (or template: `noun`), naming the first asset and counting the others
    export const refusal = (missing: ReadonlyArray<Asset>, noun: "preset" | "template" = "preset"): string => {
        const [first] = missing
        const more = missing.length > 1 ? ` The ${noun} uses ${missing.length - 1} more of your own (${
            missing.slice(1, 4).map(({name}) => name).join(", ")}${missing.length > 4 ? ", …" : ""}).` : ""
        return first.kind === "sample"
            ? `${first.name} is a sample of your own. Upload it as a community sample, then share the ${noun} again.${more}`
            : `${first.name} is a soundfont of your own. A shared ${noun} uses soundfonts from openDAW's cloud.${more}`
    }

    export const knownAssets = async (): Promise<{ samples: ReadonlySet<string>, soundfonts: ReadonlySet<string> }> => {
        const [cloud, community, soundfonts] = await Promise.all([
            OpenSampleAPI.get().all().catch(() => []),
            CommunitySampleAPI.get().all(),
            OpenSoundfontAPI.get().all().catch(() => [])
        ])
        return {
            samples: new Set([...cloud, ...community].map(({uuid}) => uuid)),
            soundfonts: new Set(soundfonts.map(({uuid}) => uuid))
        }
    }

    export const base64Of = (bytes: ArrayBuffer): string => {
        const array = new Uint8Array(bytes)
        let binary = ""
        for (let offset = 0; offset < array.length; offset += 0x8000) {
            binary += String.fromCharCode(...array.subarray(offset, offset + 0x8000))
        }
        return btoa(binary)
    }

    const Headline = "Share Preset"

    // a progress dialog from the first moment (founder, 2026-12-09: it showed nothing for seconds, then a tab opened
    // by itself); the draft opens when the member chooses Open Draft
    export const share = async (meta: PresetMeta, bytes: ArrayBuffer, connection: CommunityLink.Connection): Promise<void> => {
        const progress = RuntimeNotifier.progress({headline: Headline, message: `Checking the samples of '${meta.name}'…`})
        const result = await Promises.tryCatch(send(meta, bytes, connection, progress))
        progress.terminate()
        if (result.status === "rejected") {
            return RuntimeNotifier.info({headline: Headline, message: `Sharing failed: ${String(result.error)}`})
        }
        const outcome = result.value
        if (outcome.kind === "refused") {return RuntimeNotifier.info({headline: Headline, message: outcome.message})}
        if (outcome.url === null) {
            return RuntimeNotifier.info({
                headline: Headline,
                message: `'${meta.name}' is on the openDAW Community as a draft. Find it under Drafts in your account menu there to publish it.`
            })
        }
        const approved = await RuntimeNotifier.approve({
            headline: Headline,
            message: `'${meta.name}' is on the openDAW Community as a draft. Open it there to describe and publish it.`,
            approveText: "Open Draft",
            cancelText: "Later"
        })
        if (approved) {window.open(outcome.url, "_blank")}
    }

    type Outcome = { kind: "refused", message: string } | { kind: "draft", url: string | null }

    const send = async (meta: PresetMeta, bytes: ArrayBuffer, connection: CommunityLink.Connection,
                        progress: RuntimeNotification.ProgressUpdater): Promise<Outcome> => {
        const read = tryCatch(() => assetsOf(bytes))
        if (read.status === "failure") {return {kind: "refused", message: `This preset could not be read: ${read.error}`}}
        const refused = missing(read.value, await knownAssets())
        if (refused.length > 0) {return {kind: "refused", message: refusal(refused)}}
        progress.message = "Sending it to the community, which checks it and draws its picture…"
        const {apiBase, token} = connection
        const response = await Promises.tryCatch(fetch(`${apiBase}/api/publish/preset`, {
            method: "POST",
            credentials: "omit",
            headers: {"Content-Type": "application/json", "Authorization": `Bearer ${token}`},
            body: JSON.stringify({meta, file: base64Of(bytes)})
        }))
        if (response.status === "rejected") {return {kind: "refused", message: `Could not reach ${apiBase}. Please try again.`}}
        const parsed = await Promises.tryCatch(response.value.json())
        const body: unknown = parsed.status === "resolved" ? parsed.value : null
        if (!response.value.ok) {
            const message = CommunityLink.readString(body, "error") ?? `HTTP ${response.value.status}`
            return {
                kind: "refused",
                message: response.value.status === 401
                    ? `${message} Connect this studio to the openDAW Community again from your account there.`
                    : message
            }
        }
        const url = CommunityLink.readString(body, "url")
        const trusted = [apiBase, ...CommunityLink.allowedOrigins(import.meta.env.DEV)]
        return {kind: "draft", url: url !== null && trusted.some(origin => url.startsWith(`${origin}/`)) ? url : null}
    }
}
