import {Option, panic, Point, PrintValue, Procedure, Provider, Subscription, Terminable, ValueOrProvider} from "@opendaw/lib-std"

export type TooltipData = { readonly text: ValueOrProvider<string>, readonly clientX: number, readonly clientY: number }
export type ValueTooltipData = PrintValue & { readonly clientX: number, readonly clientY: number }
export type TextInput = {
    readonly position: Point
    readonly value: string
    readonly unit?: string
    readonly numeric?: boolean
    readonly resolvers: PromiseWithResolvers<string>
}

export interface UiHost {
    tooltip(element: Element, provider: Provider<TooltipData>): Terminable
    valueTooltip(element: Element, provider: Provider<ValueTooltipData>): Terminable
    // a text input above everything, at `position`, resolving with the typed text
    textInput(element: Element, input: TextInput): void
    // whether the mouse wheel changes a control's value (a preference)
    subscribeWheelControls(observer: Procedure<boolean>): Subscription
}

export namespace UiHost {
    const installed: { current: Option<UiHost> } = {current: Option.None}

    // the studio installs its overlays once at boot, a sandboxed frame's runtime installs its own
    export const install = (host: UiHost): void => {installed.current = Option.wrap(host)}

    export const get = (): UiHost => installed.current.match({
        none: () => panic("No UiHost installed"),
        some: host => host
    })
}
