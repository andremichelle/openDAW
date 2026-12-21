import {RuntimeNotifier} from "@opendaw/lib-std"
import {Promises} from "@opendaw/lib-runtime"
import {CommunityLink} from "@/community/CommunityLink"
import {CommunityScriptTarget} from "@/opendaw-api/CommunityIndex"

// Share on Community from a script editor (the community's founder, 2026-12-10): the script goes to the openDAW
// Community with the connection's token and waits there for its member, who describes it and creates its page. The
// community checks it as a pasted one (its @label, its panel).
export namespace CommunityScriptShare {
    const Headline = "Share Script"

    export const share = async (kind: CommunityScriptTarget, code: string, name: string,
                                connection: CommunityLink.Connection): Promise<void> => {
        if (code.trim().length === 0) {
            return RuntimeNotifier.info({headline: Headline, message: "The script is empty. Write it first, then share it."})
        }
        const titled = name.trim().length > 0 ? `'${name.trim()}'` : "your script"
        const progress = RuntimeNotifier.progress({headline: Headline, message: "Sending the script to the community…"})
        const result = await Promises.tryCatch(send(kind, code, name, connection))
        progress.terminate()
        if (result.status === "rejected") {
            return RuntimeNotifier.info({headline: Headline, message: `Sharing failed: ${String(result.error)}`})
        }
        const outcome = result.value
        if (outcome.kind === "refused") {return RuntimeNotifier.info({headline: Headline, message: outcome.message})}
        if (outcome.url === null) {
            return RuntimeNotifier.info({headline: Headline, message: `A draft of ${titled} is ready on the openDAW Community, for you to publish there.`})
        }
        // the founder, 2026-12-10: say that a draft waits there to be published, and a short button
        const approved = await RuntimeNotifier.approve({
            headline: Headline,
            message: `A draft of ${titled} is ready on the openDAW Community, for you to publish there.`,
            approveText: "Go there",
            cancelText: "Later"
        })
        if (approved) {window.open(outcome.url, "_blank")}
    }

    type Outcome = { kind: "refused", message: string } | { kind: "sent", url: string | null }

    const send = async (kind: CommunityScriptTarget, code: string, name: string,
                        connection: CommunityLink.Connection): Promise<Outcome> => {
        const {apiBase, token} = connection
        const response = await Promises.tryCatch(fetch(`${apiBase}/api/publish/script`, {
            method: "POST",
            credentials: "omit",
            headers: {"Content-Type": "application/json", "Authorization": `Bearer ${token}`},
            body: JSON.stringify({kind, code, name})
        }))
        if (response.status === "rejected") {return {kind: "refused", message: `Could not reach ${apiBase}. Please try again.`}}
        const parsed = await Promises.tryCatch(response.value.json())
        const body: unknown = parsed.status === "resolved" ? parsed.value : null
        if (!response.value.ok) {
            const message = CommunityLink.readString(body, "error") ?? `HTTP ${response.value.status}`
            // the community's own words say what to do (a 401 names Settings → Publishing → Connect the openDAW studio)
            return {kind: "refused", message}
        }
        const url = CommunityLink.readString(body, "url")
        const trusted = [apiBase, ...CommunityLink.allowedOrigins(import.meta.env.DEV)]
        return {kind: "sent", url: url !== null && trusted.some(origin => url.startsWith(`${origin}/`)) ? url : null}
    }
}
