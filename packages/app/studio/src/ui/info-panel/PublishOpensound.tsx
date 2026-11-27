import {OfflineEngineRenderer, ProjectBundle, ProjectProfile} from "@opendaw/studio-core"
import {WavFile} from "@opendaw/lib-dsp"
import {
    DefaultObservableValue,
    Errors,
    int,
    isDefined,
    isNotNull,
    isNull,
    Nullable,
    Option,
    panic,
    Procedure,
    Progress,
    RuntimeNotifier,
    tryCatch
} from "@opendaw/lib-std"
import {Promises} from "@opendaw/lib-runtime"
import {createElement} from "@opendaw/lib-jsx"
import {Dialogs} from "@/ui/components/dialogs"

export namespace PublishOpensound {
    // the site to publish to, set with VITE_OPENSOUND_URL when the studio is started or built
    export const ApiBase: string = (import.meta.env.VITE_OPENSOUND_URL ?? "https://localhost:8090").replace(/\/$/, "")
    // the token lives on this device only, never in the project or bundle
    const TokenKey = "opensound-publish-token"
    const UploadChunkSize = 4 << 20

    type Answer = { status: int, body: unknown }

    class Unauthorized extends Error {}

    export const readToken = (): Option<string> => {
        const result = tryCatch(() => localStorage.getItem(TokenKey))
        return result.status === "success" && isNotNull(result.value) && result.value.length > 0
            ? Option.wrap(result.value) : Option.None
    }

    export const forgetToken = (): void => {tryCatch(() => localStorage.removeItem(TokenKey))}

    const storeToken = (token: string): void => {tryCatch(() => localStorage.setItem(TokenKey, token))}

    export const askToken = async (): Promise<Option<string>> => {
        const input: HTMLInputElement = (
            <input type="password" className="default" placeholder="Paste your publish token"/>
        )
        const {status, error} = await Promises.tryCatch(Dialogs.show({
            headline: "opensound.io Publish Token",
            content: (
                <div>
                    <p>Create a publish token on opensound.io under Settings, Publish tokens, and paste it here.
                        It is stored on this device only.</p>
                    {input}
                </div>
            ),
            okText: "Save"
        }))
        if (status === "rejected") {
            if (Errors.isAbort(error)) {return Option.None}
            throw error
        }
        const token = input.value.trim()
        if (token.length === 0) {return Option.None}
        storeToken(token)
        return Option.wrap(token)
    }

    export const publish = async (profile: ProjectProfile, token: string,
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
        log("Uploading...")
        const upload = Array.from(crypto.getRandomValues(new Uint8Array(16)),
            byte => byte.toString(16).padStart(2, "0")).join("")
        const files: ReadonlyArray<[string, ArrayBuffer]> = [["mixdown", flacFile], ["bundle", bundleResult.value]]
        const total = files.reduce((sum, [, bytes]) => sum + bytes.byteLength, 0)
        for (const [index, [file, bytes]] of files.entries()) {
            const before = files.slice(0, index).reduce((sum, [, previous]) => sum + previous.byteLength, 0)
            for (let offset = 0; offset < bytes.byteLength; offset += UploadChunkSize) {
                const chunk = bytes.slice(offset, offset + UploadChunkSize)
                await Promises.guardedRetry(() => expectOk(post(
                        `${ApiBase}/api/publish/chunk?upload=${upload}&file=${file}&offset=${offset}`,
                        chunk, "application/octet-stream", token,
                        loaded => uploadProgress((before + offset + loaded) / total))),
                    (error, count) => !(error instanceof Unauthorized) && count < 3)
                uploadProgress((before + offset + chunk.byteLength) / total)
            }
        }
        log("Creating draft...")
        const {body} = await expectOk(post(`${ApiBase}/api/publish/finish`,
            new URLSearchParams({upload}), "application/x-www-form-urlencoded", token))
        const url = readString(body, "url")
        if (!isDefined(url)) {return panic("opensound.io answered without a draft url")}
        return url
    }

    export const openDraft = async (url: string): Promise<void> => {
        if (isNotNull(window.open(url, "_blank"))) {return}
        const approved = await RuntimeNotifier.approve({
            headline: "Draft Ready",
            message: "Your track is uploaded as a draft. Open it on opensound.io to finish publishing.",
            approveText: "Open Draft"
        })
        if (approved) {window.open(url, "_blank")}
    }

    export const isUnauthorized = (error: unknown): boolean => error instanceof Unauthorized

    const readString = (body: unknown, key: string): Nullable<string> => {
        if (typeof body !== "object" || isNull(body)) {return null}
        const value: unknown = Reflect.get(body, key)
        return typeof value === "string" ? value : null
    }

    const expectOk = async (answer: Promise<Answer>): Promise<Answer> => {
        const {status, body} = await answer
        if (status >= 200 && status < 300) {return {status, body}}
        const message = readString(body, "error") ?? `HTTP ${status}`
        if (status === 401 || status === 403) {throw new Unauthorized(message)}
        throw new Error(message)
    }

    const post = (url: string, body: XMLHttpRequestBodyInit, contentType: string, token: string,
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
        xhr.addEventListener("error", () => reject(new Error(`Could not reach ${ApiBase}`)))
        xhr.addEventListener("abort", () => reject(new Error("Upload cancelled")))
        xhr.open("POST", url)
        xhr.setRequestHeader("Content-Type", contentType)
        xhr.setRequestHeader("Authorization", `Bearer ${token}`)
        xhr.send(body)
        return promise
    }
}
