import {OfflineEngineRenderer, ProjectBundle, ProjectProfile} from "@opendaw/studio-core"
import {WavFile} from "@opendaw/lib-dsp"
import {
    DefaultObservableValue,
    int,
    isDefined,
    isNotNull,
    Option,
    panic,
    Procedure,
    Progress,
    Provider,
    RuntimeNotifier,
    TimeSpan,
    tryCatch
} from "@opendaw/lib-std"
import {Promises, Wait} from "@opendaw/lib-runtime"
import {CommunityLink} from "@/community/CommunityLink"

export namespace PublishCommunity {
    const UploadChunkSize = 4 << 20
    const MaxAttempts = 3

    type Answer = { status: int, body: unknown }

    class Unauthorized extends Error {}

    export const publish = async (profile: ProjectProfile, connection: CommunityLink.Connection,
                                  progress: Progress.Handler, log: Procedure<string>): Promise<string> => {
        const [bundleProgress, ffmpegProgress, convertProgress, uploadProgress] = Progress.split(progress, 5)
        log("Preparing project for upload...")
        const bundleResult = await Promises.tryCatch(ProjectBundle.encode(profile.copyForUpload(), bundleProgress))
        if (bundleResult.status === "rejected") {return panic(bundleResult.error)}
        log("Mixdown audio...")
        const renderProgress = new DefaultObservableValue(0.0)
        const mixdownResult = await Promises.tryCatch(OfflineEngineRenderer.start(profile.project.copy(), Option.None, renderProgress, undefined, 48_000))
        if (mixdownResult.status === "rejected") {return panic(mixdownResult.error)}
        log("Loading FFmpeg...")
        const {FFmpegWorker} = await Promises.guardedRetry(() =>
            import("@opendaw/studio-core/FFmpegWorker"), (_, count) => count < 10)
        const ffmpegResult = await Promises.tryCatch(FFmpegWorker.load(ffmpegProgress))
        if (ffmpegResult.status === "rejected") {return panic(ffmpegResult.error)}
        log("Converting to FLAC...")
        const flacFile = await ffmpegResult.value.flacConverter()
            .convert(new Blob([WavFile.encodeInts24(mixdownResult.value)]), convertProgress)
        const {apiBase, token} = connection
        log("Uploading...")
        const upload = await uploadFiles(connection, [["mixdown", flacFile], ["bundle", bundleResult.value]], uploadProgress)
        log("Creating draft...")
        const {body} = await expectOk(post(`${apiBase}/api/publish/finish`,
            new URLSearchParams({upload}), "application/x-www-form-urlencoded", token, apiBase))
        const url = CommunityLink.readString(body, "url")
        const where = `Open the openDAW Community, find the draft under Drafts in your account menu and finish publishing there.`
        if (!isDefined(url)) {
            return panic(`Your track is uploaded, but the openDAW Community sent no link to its draft. ${where}`)
        }
        // a link on the address this studio is connected to, or on another of the community's own addresses (it moved
        // to opendaw.community; connections made before still talk to the former one)
        const trusted = [apiBase, ...CommunityLink.allowedOrigins(import.meta.env.DEV)]
        if (!trusted.some(origin => url.startsWith(`${origin}/`))) {
            return panic(`Your track is uploaded, but the openDAW Community sent a draft link on an address this ` +
                `studio does not know (${url.split("/").slice(0, 3).join("/")}), so it is not opened. ${where}`)
        }
        return url
    }

    export const connect = async (apiBase: string, code: string): Promise<CommunityLink.Connection> => {
        const response = await Promises.tryCatch(fetch(`${apiBase}/api/publish/connect`, {
            method: "POST",
            headers: {"Content-Type": "application/json"},
            body: JSON.stringify({code})
        }))
        if (response.status === "rejected") {return panic(`Could not reach ${apiBase}.`)}
        const parsed = await Promises.tryCatch(response.value.json())
        const body: unknown = parsed.status === "resolved" ? parsed.value : null
        if (!response.value.ok) {
            return panic(CommunityLink.readString(body, "error") ?? `HTTP ${response.value.status}`)
        }
        return CommunityLink.fromAnswer(body, apiBase).unwrap("The openDAW Community answered without a token.")
    }

    export const openDraft = async (url: string): Promise<void> => {
        if (isNotNull(window.open(url, "_blank"))) {return}
        const approved = await RuntimeNotifier.approve({
            headline: "Draft Ready",
            message: "Your track is uploaded as a draft. Open it on the openDAW Community to finish publishing.",
            approveText: "Open Draft"
        })
        if (approved) {window.open(url, "_blank")}
    }

    export const isUnauthorized = (error: unknown): boolean => error instanceof Unauthorized

    // The community's upload protocol: each file in raw chunks of 4 MiB (retried), under a new upload id. Answers the
    // id, which a finish request then names (/api/publish/finish for a track, /api/publish/template/finish for a
    // template).
    export const uploadFiles = async (connection: CommunityLink.Connection,
                                      files: ReadonlyArray<[string, ArrayBuffer]>,
                                      progress: Progress.Handler): Promise<string> => {
        const {apiBase, token} = connection
        const upload = Array.from(crypto.getRandomValues(new Uint8Array(16)),
            byte => byte.toString(16).padStart(2, "0")).join("")
        const total = files.reduce((sum, [, bytes]) => sum + bytes.byteLength, 0)
        for (const [index, [file, bytes]] of files.entries()) {
            const before = files.slice(0, index).reduce((sum, [, previous]) => sum + previous.byteLength, 0)
            for (let offset = 0; offset < bytes.byteLength; offset += UploadChunkSize) {
                const chunk = bytes.slice(offset, offset + UploadChunkSize)
                await withRetries(() => expectOk(post(
                    `${apiBase}/api/publish/chunk?upload=${upload}&file=${file}&offset=${offset}`,
                    chunk, "application/octet-stream", token, apiBase,
                    loaded => progress((before + offset + loaded) / total))))
                progress((before + offset + chunk.byteLength) / total)
            }
        }
        return upload
    }

    // finishes an upload at `path`: the community's answer, or its reason as the error's message
    export const finish = async (connection: CommunityLink.Connection, path: string, upload: string): Promise<unknown> => {
        const {apiBase, token} = connection
        const {body} = await expectOk(post(`${apiBase}${path}`,
            new URLSearchParams({upload}), "application/x-www-form-urlencoded", token, apiBase))
        return body
    }

    // like Promises.guardedRetry, but a refused token is thrown as it is (guardedRetry wraps every error)
    const withRetries = async (factory: Provider<Promise<Answer>>, count: int = 1): Promise<Answer> => {
        const result = await Promises.tryCatch(factory())
        if (result.status === "resolved") {return result.value}
        if (result.error instanceof Unauthorized || count >= MaxAttempts) {throw result.error}
        await Wait.timeSpan(TimeSpan.seconds(1))
        return withRetries(factory, count + 1)
    }

    const expectOk = async (answer: Promise<Answer>): Promise<Answer> => {
        const {status, body} = await answer
        if (status >= 200 && status < 300) {return {status, body}}
        const message = CommunityLink.readString(body, "error") ?? `HTTP ${status}`
        if (status === 401) {throw new Unauthorized(message)}
        throw new Error(message)
    }

    const post = (url: string, body: XMLHttpRequestBodyInit, contentType: string, token: string, apiBase: string,
                  progress: Procedure<number> = () => {}): Promise<Answer> => {
        const {resolve, reject, promise} = Promise.withResolvers<Answer>()
        const xhr = new XMLHttpRequest()
        xhr.upload.addEventListener("progress", event => {
            if (event.lengthComputable) {progress(event.loaded)}
        })
        xhr.addEventListener("load", () => {
            const parsed = tryCatch(() => JSON.parse(xhr.responseText))
            resolve({status: xhr.status, body: parsed.status === "success" ? parsed.value : null})
        })
        xhr.addEventListener("error", () => reject(new Error(`Could not reach ${apiBase}`)))
        xhr.addEventListener("abort", () => reject(new Error("Upload cancelled")))
        xhr.open("POST", url)
        xhr.setRequestHeader("Content-Type", contentType)
        xhr.setRequestHeader("Authorization", `Bearer ${token}`)
        xhr.send(body)
        return promise
    }
}
