import {Exec, Nullable, Procedure, Terminator} from "@opendaw/lib-std"
import {createElement} from "@opendaw/lib-jsx"
import {PluginEditorContext} from "@opendaw/studio-adapters"
import {IconSymbol} from "@opendaw/studio-enums"
import {Dialog, dialogButton} from "@/ui/components/Dialog"

type Button = { readonly text: string, readonly primary?: boolean, readonly action: Procedure<Exec> }

// A plugin's modal dialog: the studio draws the headline and the buttons, the plugin the body; buttons can arrive later
export namespace PluginDialogs {
    export type Shown = {
        readonly close: Exec
        // the buttons of a body that arrive after the dialog opened (a frame's)
        readonly buttons: Procedure<ReadonlyArray<Button>>
    }

    export const isDialog = (spec: PluginEditorContext.Dialog | PluginEditorContext.DialogHead): spec is PluginEditorContext.Dialog =>
        Array.isArray(Reflect.get(spec, "buttons"))

    // `scope` ends when the dialog closes
    export const show = ({headline, icon, growWidth}: PluginEditorContext.DialogHead, body: HTMLElement,
                         buttons: ReadonlyArray<Button>, scope: Terminator): Shown => {
        const footer: { element: Nullable<HTMLElement> } = {element: null}
        const dialog: HTMLDialogElement = (
            <Dialog headline={headline} icon={IconSymbol.fromName(icon)} cancelable={true} growWidth={growWidth}
                    footer={element => footer.element = element}
                    buttons={buttons.map(({text, primary, action}) => ({
                        text, primary, onClick: handler => action(() => handler.close())
                    }))}>{body}</Dialog>
        )
        document.body.appendChild(dialog)
        dialog.addEventListener("close", () => scope.terminate(), {once: true})
        dialog.showModal()
        const close = (): void => dialog.close()
        const added: { scope: Terminator, elements: ReadonlyArray<HTMLElement> } = {scope: scope.spawn(), elements: []}
        return {
            close,
            buttons: list => {
                added.scope.terminate()
                added.elements.forEach(element => element.remove())
                added.scope = scope.spawn()
                added.elements = list.map(({text, primary, action}) => dialogButton(added.scope, close, {
                    text, primary, onClick: () => action(close)
                }))
                added.elements.forEach(element => footer.element?.appendChild(element))
            }
        }
    }
}
