import {PanelType} from "@/ui/workspace/PanelType.ts"
import {Workspace} from "@/ui/workspace/Workspace.ts"
import {PanelMemory} from "@/ui/workspace/PanelMemory.ts"
import {IconSymbol} from "@opendaw/studio-enums"

export class PanelState {
    static create(schema: Workspace.PanelConfig): PanelState {return new PanelState(schema)}

    readonly type = "panel"
    readonly #panelType: PanelType

    readonly #name: string
    readonly #icon: IconSymbol
    readonly #constrains: Workspace.LayoutConstrains
    readonly #minimizable: boolean
    readonly #popoutable: boolean

    #minimized: boolean

    private constructor(config: Workspace.PanelConfig) {
        this.#panelType = config.panelType
        this.#name = config.name
        this.#icon = config.icon
        this.#constrains = config.constrains
        this.#minimizable = config.notMinimizable !== true
        this.#popoutable = config.notPopoutable !== true
        this.#minimized = PanelMemory.isMinimized(config.panelType).unwrapOrElse(config.minimized ?? false)
    }

    get panelType(): PanelType {return this.#panelType}
    get name(): string {return this.#name}
    get icon(): IconSymbol {return this.#icon}
    get constrains(): Workspace.LayoutConstrains {return this.#constrains}
    get isMinimized(): boolean {return this.#minimized && this.#minimizable}
    set isMinimized(value: boolean) {
        this.#minimized = value && this.#minimizable
        if (this.#minimizable) {PanelMemory.setMinimized(this.#panelType, this.#minimized)}
    }
    get minimizable(): boolean {return this.#minimizable}
    get popoutable(): boolean {return this.#popoutable}
}