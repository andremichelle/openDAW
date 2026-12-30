import {isDefined, Option, RuntimeNotifier} from "@opendaw/lib-std"
import {CommunityConnection} from "@/community/CommunityConnection"
import {CommunityLink} from "@/community/CommunityLink"
import {CommunityStatus} from "@/community/CommunityStatus"
import {PublishCommunity} from "@/community/PublishCommunity"

export namespace CommunityConnect {
    // Exchanges the link's code and asks before this studio keeps the connection: a link prepared by someone else
    // carries a code of their account, and what is shared or backed up from here would go there. The account is only
    // known once the code is exchanged, so a refused connection is ended on the community again.
    // None: refused, nothing changed here.
    export const run = async (apiBase: string, code: string): Promise<Option<CommunityLink.Connection>> => {
        const dialog = RuntimeNotifier.progress({headline: "Connecting..."})
        const connection = await PublishCommunity.connect(apiBase, code).finally(() => dialog.terminate())
        const previous = CommunityConnection.current.unwrapOrNull()
        const replaces = isDefined(previous) && previous.handle !== connection.handle
            ? ` This replaces the connection to @${previous.handle}.` : ""
        const approved = await RuntimeNotifier.approve({
            headline: "Connect Studio?",
            message: `Is @${connection.handle} your account on the openDAW Community? What you share and back up from this browser goes to that account.${replaces}`,
            approveText: "Connect Studio",
            cancelText: "Cancel"
        })
        if (!approved) {
            await CommunityStatus.revoke(connection)
            return Option.None
        }
        return Option.wrap(connection)
    }
}
