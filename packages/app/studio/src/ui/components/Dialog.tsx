import css from "./Dialog.sass?inline"
import {Exec, isDefined, ObservableValue, Procedure, safeExecute, Terminator} from "@opendaw/lib-std"
import {createElement, JsxValue} from "@opendaw/lib-jsx"
import {Button} from "@/ui/components/Button.tsx"
import {Icon} from "@/ui/components/Icon.tsx"
import {Colors, IconSymbol} from "@opendaw/studio-enums"
import {Events, Html} from "@opendaw/lib-dom"
import {Layers} from "@/ui/surface/Layers.tsx"

const className = Html.adoptStyleSheet(css, "Dialog")

export interface DialogHandler {
    close(): void
}

export type Button = {
    text: string
    onClick: Procedure<DialogHandler>
    primary?: boolean
    disabled?: ObservableValue<boolean>
}

type Construct = {
    headline: string
    icon: IconSymbol
    onCancel?: Exec
    cancelable?: boolean
    buttons?: ReadonlyArray<Button>
    leading?: JsxValue
    style?: Partial<CSSStyleDeclaration>
    growWidth?: boolean
    error?: boolean
    // the footer, for buttons that arrive later
    footer?: Procedure<HTMLElement>
}

// a button of a dialog's footer, `close` closes the dialog
export const dialogButton = (lifecycle: Terminator, close: Exec, {onClick, primary, text, disabled}: Button): HTMLElement => (
    <Button lifecycle={lifecycle}
            disabled={disabled}
            onClick={() => {
                if (disabled?.getValue() === true) {return}
                onClick({close})
            }}
            appearance={primary === true ? {
                framed: true,
                color: Colors.blue
            } : {
                color: Colors.gray
            }}><span>{text}</span></Button>
)

export const Dialog = (
    {headline, icon, onCancel, buttons, leading, cancelable, style, growWidth, error, footer}: Construct, children: JsxValue) => {
    const lifecycle = new Terminator()
    const dialog: HTMLDialogElement = (
        <dialog className={Html.buildClassList(className, error && "error", growWidth && "grow-width")} style={style}>
            <h1><Icon symbol={icon}/> <span>{headline}</span></h1>
            {children}
            <footer onInit={(element: HTMLElement) => footer?.(element)}>
                {isDefined(leading) && <div className="leading">{leading}</div>}
                {buttons?.map(button => dialogButton(lifecycle, () => dialog.close(), button))}
            </footer>
        </dialog>
    )
    Layers.install(dialog)
    let forcedClose = false
    if (cancelable === false) {
        dialog.oncancel = (event) => {
            event.preventDefault()
            // Chrome closes anyway when there was no user activation since the last close request
            forcedClose = !event.cancelable
        }
    }
    dialog.onkeydown = (event) => {
        if (!(cancelable !== false && event.key === "Escape") && !Events.isTextInput(event.target)) {
            if (event.code !== "F12") {
                event.preventDefault()
            }
            event.stopPropagation()
        }
    }
    dialog.onclose = (event) => {
        if (forcedClose) {
            forcedClose = false
            event.stopImmediatePropagation()
            dialog.showModal()
            return
        }
        lifecycle.terminate()
        if (dialog.returnValue === "") {
            safeExecute(onCancel)
        }
        dialog.remove()
    }
    return dialog
}