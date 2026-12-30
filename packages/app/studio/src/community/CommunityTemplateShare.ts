import {DefaultObservableValue, Errors, Option, Progress, RuntimeNotifier, UUID} from "@opendaw/lib-std"
import {Promises} from "@opendaw/lib-runtime"
import {ProjectBundle, ProjectMeta, ProjectProfile} from "@opendaw/studio-core"
import {CommunityLink} from "@/community/CommunityLink"
import {PublishCommunity} from "@/community/PublishCommunity"

// Save to Community (the community's plans/23-project-templates.md, founder 2026-12-11): the Save as Template dialog
// sends the template to the community alone (nothing saved here) as a draft; its description, tags and licence (the
// openDAW Community Licence or CC0) are chosen there. A template travels as a bundle with its own sounds (founder,
// 2026-12-11): every sample, soundfont and plugin it uses goes with it, a new id each time and no cover. It goes up as
// a track's bundle does (chunks), finished as a template; the community checks it and answers with the draft.
export namespace CommunityTemplateShare {
    const Headline = "Save to Community"

    export const share = async (profile: ProjectProfile, name: string, connection: CommunityLink.Connection): Promise<void> => {
        // a copy, named as chosen (as TemplateStorage.saveAsTemplate): the project keeps its name in itself, so the open
        // one stays as it is
        const meta = ProjectMeta.copy(profile.meta)
        delete meta.radioToken // never carry a publish token into a template
        const template = new ProjectProfile(UUID.generate(), profile.project.copy(), meta, Option.None)
        template.updateMetaData("name", name)
        const done = new DefaultObservableValue(0.0)
        const progress = RuntimeNotifier.progress({headline: Headline, message: `Packing '${name}' with its sounds…`,
            progress: done})
        const [packing, uploading] = Progress.split(value => done.setValue(value), 2)
        const result = await Promises.tryCatch((async () => {
            const bundle = await ProjectBundle.encode(template, packing)
            progress.message = `Sending '${name}' to the community, which checks it…`
            const upload = await PublishCommunity.uploadFiles(connection, [["bundle", bundle]], uploading)
            return PublishCommunity.finish(connection, "/api/publish/template/finish", upload)
        })())
        progress.terminate()
        if (result.status === "rejected") {
            if (Errors.isAbort(result.error)) {return}
            const message = result.error instanceof Error ? result.error.message : String(result.error)
            return RuntimeNotifier.info({
                headline: Headline,
                message: PublishCommunity.isUnauthorized(result.error)
                    ? `${message} Connect this studio to the openDAW Community again from your account there.`
                    : `'${name}' stays unshared. ${message}`
            })
        }
        const url = CommunityLink.readString(result.value, "url")
        const trusted = [connection.apiBase, ...CommunityLink.allowedOrigins(import.meta.env.DEV)]
        if (url === null || !trusted.some(origin => url.startsWith(`${origin}/`))) {
            return RuntimeNotifier.info({
                headline: Headline,
                message: `'${name}' is on the openDAW Community as a draft. Find it under Drafts in your account menu there to publish it.`
            })
        }
        const approved = await RuntimeNotifier.approve({
            headline: Headline,
            message: `'${name}' is on the openDAW Community as a draft. Open it there to describe and publish it.`,
            approveText: "Open Draft",
            cancelText: "Later"
        })
        if (approved) {window.open(url, "_blank")}
    }
}
