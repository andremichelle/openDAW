import * as z from "zod"
import {DefaultObservableValue, EmptyProcedure, Errors, isDefined, Option, panic} from "@opendaw/lib-std"
import {Promises} from "@opendaw/lib-runtime"
import {WavFile} from "@opendaw/lib-dsp"
import {MixdownSection, OfflineEngineRenderer, Project} from "@opendaw/studio-core"
import {CommunityLink} from "@/community/CommunityLink"
import {PublishCommunity} from "@/community/PublishCommunity"
import {Tutorial} from "@/tutorial/Tutorial"
import {TutorialDuration} from "@/tutorial/TutorialDuration"
import {TutorialFile} from "@/tutorial/TutorialFile"
import {TutorialState} from "@/tutorial/TutorialState"

export namespace CommunityTutorialShare {
    export type Request = {
        readonly tutorial: Tutorial
        readonly description: string
        // the published tutorial this one is a new version of
        readonly replaces?: string
    }

    const envelope = z.strictObject({
        tutorial: z.unknown(), description: z.string().trim().min(1), replaces: z.uuid().optional()
    })

    export const parse = (json: unknown): Request => {
        const {data, error} = envelope.safeParse(json)
        if (!isDefined(data)) {return panic(isDefined(error) ? z.prettifyError(error) : "The tutorial could not be read.")}
        const {tutorial, description, replaces} = data
        return {tutorial: TutorialFile.parse(tutorial), description, replaces}
    }

    export const share = async (request: Request, source: Project, connection: CommunityLink.Connection,
                                abortSignal: AbortSignal): Promise<string> => {
        const missing = TutorialState.missingIn(source, request.tutorial)
        if (missing.nonEmpty()) {
            const {headline, text, action} = missing.unwrap()
            return panic(`The open project is not the end result of the tutorial. Part "${headline}", "${text}" is not done: ${JSON.stringify(action)}`)
        }
        const preview = await renderPreview(source.copy(), abortSignal)
        if (abortSignal.aborted) {return Promise.reject(Errors.AbortError)}
        const file = new TextEncoder().encode(JSON.stringify({
            version: 1, ...request, minutes: TutorialDuration.minutesOf(request.tutorial)
        }))
        const upload = await PublishCommunity.uploadFiles(connection, [["mixdown", preview], ["bundle", file.buffer]], EmptyProcedure)
        if (abortSignal.aborted) {return Promise.reject(Errors.AbortError)}
        const url = CommunityLink.readString(
            await PublishCommunity.finish(connection, "/api/publish/tutorial/finish", upload), "url")
        return url ?? `${connection.apiBase}/drafts`
    }

    // the second pass of the loop starts with the tail of the first
    const renderPreview = async (project: Project, abortSignal: AbortSignal): Promise<ArrayBuffer> => {
        const section = MixdownSection.collect(project).find(({type, passes}) => type === "loop" && passes === 2)
            ?? panic("Set the loop around the end result first, it is the preview.")
        const audio = await OfflineEngineRenderer.renderSection(project, Option.None, section, new DefaultObservableValue(0.0), abortSignal)
        if (abortSignal.aborted) {return Promise.reject(Errors.AbortError)}
        const {FFmpegWorker} = await Promises.guardedRetry(() =>
            import("@opendaw/studio-core/FFmpegWorker"), (_, count) => count < 10)
        const worker = await FFmpegWorker.load()
        return worker.flacConverter().convert(new Blob([WavFile.encodeInts24(audio)]), EmptyProcedure)
    }
}
