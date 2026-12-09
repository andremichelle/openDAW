import {AnimationFrame} from "@opendaw/lib-dom"
import {Layers} from "./Layers"
import {Option, Provider, Terminable} from "@opendaw/lib-std"

export type ClientPosition = { clientX: number, clientY: number }

export abstract class AbstractTooltip<DATA extends ClientPosition> {
    readonly #layers: Layers

    readonly #element: HTMLElement

    #current: Option<{ updater: Terminable, provider: Provider<DATA> }> = Option.None
    #stopDelay: Option<Terminable> = Option.None

    protected constructor(layers: Layers) {
        this.#layers = layers

        this.#element = this.createElement()
    }

    protected abstract createElement(): HTMLElement
    protected abstract update(data: DATA): void
    protected abstract showDelayInMs(): number
    protected abstract hideDelayInMs(): number

    show(provider: Provider<DATA>): void {
        this.#stopDelay.ifSome(delay => delay.terminate())
        this.#stopDelay = Option.None
        if (this.#current.isEmpty()) {
            this.#current = Option.wrap({updater: this.#startDeplayed(provider), provider})
        } else if (this.#current.unwrap().provider === provider) {
            if (this.#element.isConnected) {
                return
            } else if (!this.#layers.hasFlyout) {
                this.#attach()
                this.#current.ifSome(({updater}) => updater.terminate())
                this.#current = Option.wrap({updater: this.#start(provider), provider})
            }
        } else {
            this.#current.ifSome(({updater}) => updater.terminate())
            if (this.#element.isConnected) {
                this.#current = Option.wrap({updater: this.#start(provider), provider})
            } else {
                this.#current = Option.wrap({updater: this.#startDeplayed(provider), provider})
            }
        }
    }

    hide(): void {
        if (!this.#element.isConnected) {
            this.#stop()
            return
        }
        if (this.#stopDelay.isEmpty()) {
            const start = performance.now()
            this.#stopDelay = Option.wrap(AnimationFrame.add(() => {
                if (performance.now() - start >= this.hideDelayInMs()) {
                    this.#stopDelay.ifSome(delay => delay.terminate())
                    this.#stopDelay = Option.None
                    this.#stop()
                }
            }))
        }
    }

    forceHide(): void {this.#stop()}

    get element(): HTMLElement {return this.#element}

    #start(provider: Provider<DATA>): Terminable {
        return AnimationFrame.add(() => this.#update(provider()))
    }

    #startDeplayed(provider: Provider<DATA>): Terminable {
        const start = performance.now()
        const state = {shown: false}
        return AnimationFrame.add(() => {
            if (!state.shown) {
                if (performance.now() - start < this.showDelayInMs()) {return}
                state.shown = true
                if (this.#layers.hasFlyout) {
                    this.#stop()
                    return
                }
                this.#attach()
            }
            this.#update(provider())
        })
    }

    #update(data: DATA): void {
        this.update(data)
        const origin = this.#layers.origin
        const clientX = Math.min(data.clientX - origin.x, this.#layers.width - this.#element.clientWidth)
        const clientY = Math.min(data.clientY - origin.y, this.#layers.height - this.#element.clientHeight)
        this.#element.style.transform = `translate(${clientX}px, ${clientY}px)`
    }

    #stop(): void {
        this.#detach()
        this.#current.ifSome(({updater}) => updater.terminate())
        this.#current = Option.None
        this.#stopDelay.ifSome(delay => delay.terminate())
        this.#stopDelay = Option.None
    }

    #attach(): void {
        this.#layers.flyout.appendChild(this.#element)
        this.#element.focus()
    }

    #detach(): void {
        if (this.#element.isConnected) {this.#element.remove()}
    }
}