import {Option, RuntimeNotification, RuntimeNotifier, tryCatch} from "@opendaw/lib-std"
import {Promises} from "@opendaw/lib-runtime"
import {ProjectSkeleton} from "@opendaw/studio-adapters"
import {ProjectMeta} from "@opendaw/studio-core"
import {CommunityLink} from "@/community/CommunityLink"
import {CommunityPresetShare} from "@/community/CommunityPresetShare"

// Save to Community (the community's plans/23-project-templates.md, founder 2026-12-11): a template saved in the Save
// as Template dialog goes to the community as a draft, its description and tags finished there, under CC0. As a shared
// preset, it may use only what everyone can load (openDAW's cloud samples and soundfonts, community samples): the
// studio checks that first, then sends the project, its name and its cover with the connection's token; the community
// checks it again and answers with the draft.
export namespace CommunityTemplateShare {
    export type Template = { uuid: string, meta: ProjectMeta, project: ArrayBuffer, cover: Option<ArrayBuffer> }

    const Headline = "Save to Community"

    export const share = async (template: Template, connection: CommunityLink.Connection): Promise<void> => {
        const {name} = template.meta
        const progress = RuntimeNotifier.progress({headline: Headline, message: `Checking the samples of '${name}'…`})
        const result = await Promises.tryCatch(send(template, connection, progress))
        progress.terminate()
        if (result.status === "rejected") {
            return RuntimeNotifier.info({headline: Headline, message: `Sharing failed: ${String(result.error)}`})
        }
        const outcome = result.value
        if (outcome.kind === "refused") {
            return RuntimeNotifier.info({headline: Headline, message: `'${name}' is saved here. ${outcome.message}`})
        }
        if (outcome.url === null) {
            return RuntimeNotifier.info({
                headline: Headline,
                message: `'${name}' is saved here and on the openDAW Community as a draft. Find it under Drafts in your account menu there to publish it.`
            })
        }
        const approved = await RuntimeNotifier.approve({
            headline: Headline,
            message: `'${name}' is saved here and on the openDAW Community as a draft. Open it there to describe and publish it.`,
            approveText: "Open Draft",
            cancelText: "Later"
        })
        if (approved) {window.open(outcome.url, "_blank")}
    }

    type Outcome = { kind: "refused", message: string } | { kind: "draft", url: string | null }

    const send = async ({uuid, meta, project, cover}: Template, connection: CommunityLink.Connection,
                        progress: RuntimeNotification.ProgressUpdater): Promise<Outcome> => {
        const read = tryCatch(() => CommunityPresetShare.assetsOfGraph(ProjectSkeleton.graphChunk(project) as ArrayBuffer))
        if (read.status === "failure") {return {kind: "refused", message: `This template could not be read: ${read.error}`}}
        const refused = CommunityPresetShare.missing(read.value, await CommunityPresetShare.knownAssets())
        if (refused.length > 0) {return {kind: "refused", message: CommunityPresetShare.refusal(refused, "template")}}
        progress.message = "Sending it to the community, which checks it…"
        const {apiBase, token} = connection
        const body = {
            meta: {uuid, name: meta.name, description: meta.description, tags: meta.tags},
            project: CommunityPresetShare.base64Of(project),
            ...cover.match({none: () => ({}), some: bytes => ({cover: CommunityPresetShare.base64Of(bytes)})})
        }
        const response = await Promises.tryCatch(fetch(`${apiBase}/api/publish/template`, {
            method: "POST",
            credentials: "omit",
            headers: {"Content-Type": "application/json", "Authorization": `Bearer ${token}`},
            body: JSON.stringify(body)
        }))
        if (response.status === "rejected") {return {kind: "refused", message: `Could not reach ${apiBase}. Please try again.`}}
        const parsed = await Promises.tryCatch(response.value.json())
        const answer: unknown = parsed.status === "resolved" ? parsed.value : null
        if (!response.value.ok) {
            const message = CommunityLink.readString(answer, "error") ?? `HTTP ${response.value.status}`
            return {
                kind: "refused",
                message: response.value.status === 401
                    ? `${message} Connect this studio to the openDAW Community again from your account there.`
                    : message
            }
        }
        const url = CommunityLink.readString(answer, "url")
        const trusted = [apiBase, ...CommunityLink.allowedOrigins(import.meta.env.DEV)]
        return {kind: "draft", url: url !== null && trusted.some(origin => url.startsWith(`${origin}/`)) ? url : null}
    }
}
