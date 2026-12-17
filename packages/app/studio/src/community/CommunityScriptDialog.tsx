import {DefaultObservableValue, Errors, Notifier, Nullable, Terminator} from "@opendaw/lib-std"
import {createElement} from "@opendaw/lib-jsx"
import {IconSymbol} from "@opendaw/studio-enums"
import {Dialog} from "@/ui/components/Dialog"
import {Surface} from "@/ui/surface/Surface"
import {CommunityLink} from "@/community/CommunityLink"
import {CommunityScriptBrowser, CommunityScriptPick} from "@/community/CommunityScriptBrowser"
import {CommunityScriptIndex} from "@/community/CommunityScriptIndex"

// Community Scripts: the scripts of the editor's kind published on the openDAW Community (every studio, connected or
// not: founder, 2026-12-17)
export namespace CommunityScriptDialog {
    export const show = async ({connection, kind}: {
        connection: Nullable<CommunityLink.Connection>
        kind: CommunityScriptIndex.Kind
    }): Promise<CommunityScriptPick> => {
        const {resolve, reject, promise} = Promise.withResolvers<CommunityScriptPick>()
        const lifecycle = new Terminator()
        const nothingSelected = lifecycle.own(new DefaultObservableValue(true))
        const openRequests = lifecycle.own(new Notifier<void>())
        const dialog: HTMLDialogElement = (
            <Dialog headline="Community Scripts"
                    icon={IconSymbol.Code}
                    buttons={[
                        {text: "Close", onClick: () => dialog.close()},
                        {text: "Open", primary: true, disabled: nothingSelected, onClick: () => openRequests.notify()}
                    ]}
                    cancelable={true} growWidth={true} style={{width: "min(80em, 92vw)", height: "75vh"}}>
                <div style={{height: "1em"}}/>
                <CommunityScriptBrowser lifecycle={lifecycle}
                                        connection={connection}
                                        kind={kind}
                                        nothingSelected={nothingSelected}
                                        openRequests={openRequests}
                                        open={pick => {
                                            resolve(pick)
                                            dialog.close()
                                        }}/>
            </Dialog>
        )
        dialog.addEventListener("close", () => reject(Errors.AbortError))
        Surface.get().body.appendChild(dialog)
        dialog.showModal()
        return promise.finally(() => lifecycle.terminate())
    }
}
