import {DefaultObservableValue, Errors, isNull, RuntimeNotifier} from "@opendaw/lib-std"
import {Promises} from "@opendaw/lib-runtime"
import {ProjectProfile} from "@opendaw/studio-core"
import {PublishCommunity} from "@/community/PublishCommunity"
import {CommunityConnection} from "@/community/CommunityConnection"

// Uploads a saved project as a track's draft to the openDAW Community and opens the draft there. Project Info's
// Community button and the footer's Community menu share it.
export namespace PublishProject {
    export const run = async (saved: ProjectProfile): Promise<void> => {
        const connection = CommunityConnection.current.unwrapOrNull()
        if (isNull(connection)) {return}
        const progressValue = new DefaultObservableValue(0.0)
        const dialog = RuntimeNotifier.progress({headline: "Uploading", progress: progressValue})
        const {status, value: draftUrl, error} = await Promises.tryCatch(PublishCommunity.publish(saved,
            connection, progress => progressValue.setValue(progress), message => dialog.message = message))
        dialog.terminate()
        if (status === "rejected") {
            if (Errors.isAbort(error)) {return}
            if (PublishCommunity.isUnauthorized(error)) {
                CommunityConnection.disconnect()
                return RuntimeNotifier.info({
                    headline: "Connection Revoked",
                    message: `The openDAW Community did not accept this browser's connection (${error instanceof Error ? error.message : String(error)}). It is removed here. To publish again, press "Connect the openDAW studio" in the community's Settings.`
                })
            }
            // the message is a sentence of its own, without the "Error:" a string of the error object would put first
            return RuntimeNotifier.info({
                headline: "Upload Failed",
                message: error instanceof Error ? error.message : String(error)
            })
        }
        return PublishCommunity.openDraft(draftUrl)
    }
}
