import {Exec, Func, isDefined, Option, Procedure, Terminable, Terminator} from "@opendaw/lib-std"
import {Field, PointerField} from "@opendaw/lib-box"
import {PluginDevices} from "@opendaw/studio-adapters"
import {FrameProtocol} from "@opendaw/plugin-frame"
import {StudioService} from "@/service/StudioService"
import {PluginEditorMenus} from "@/ui/devices/PluginEditorMenus"
import {NamModelState} from "@/ui/devices/audio-effects/NeuralAmp/NamModelState"

type State = Extract<FrameProtocol.HostMessage, { type: "nam-state" }>
type Labels = { pack: State["pack"], model: State["model"], steps: State["steps"], loaded: boolean }
type Panel = { readonly state: NamModelState.State, readonly lifecycle: Terminator, readonly labels: Labels, sent: string }

// The Neural Amp Modeler panels a frame shows: the studio browses and downloads, sends labels and the model menu
export class PluginFrameNamModels implements Terminable {
    static readonly #MAX_PANELS = 8
    static readonly #logo: { source: Option<string>, loading: boolean } = {source: Option.None, loading: false}

    readonly #service: StudioService
    readonly #send: Procedure<FrameProtocol.HostMessage>
    readonly #fieldAt: Func<string, Option<Field>>
    readonly #panels: Map<string, Panel>

    constructor(service: StudioService,
                send: Procedure<FrameProtocol.HostMessage>,
                fieldAt: Func<string, Option<Field>>) {
        this.#service = service
        this.#send = send
        this.#fieldAt = fieldAt
        this.#panels = new Map()
    }

    // false for any other message
    receive(message: FrameProtocol.FrameMessage): boolean {
        switch (message.type) {
            case "nam-watch": {
                const {key, watch} = message
                if (!watch) {
                    this.#panels.get(key)?.lifecycle.terminate()
                    this.#panels.delete(key)
                    return true
                }
                if (this.#panels.has(key) || this.#panels.size >= PluginFrameNamModels.#MAX_PANELS) {return true}
                this.#fieldAt(key)
                    .flatMap(field => field instanceof PointerField && PluginDevices.isNeuralAmpModel(field) ? Option.wrap(field) : Option.None)
                    .ifSome(pointer => {
                        PluginFrameNamModels.#loadLogo()
                        const {boxGraph, editing} = this.#service.project
                        const lifecycle = new Terminator()
                        const state = NamModelState.create(lifecycle, boxGraph, editing, pointer)
                        const labels: Labels = {
                            pack: undefined, model: {text: "", empty: true}, steps: {previous: false, next: false}, loaded: false
                        }
                        state.bind({
                            pack: value => labels.pack = value, model: value => labels.model = value,
                            steps: value => labels.steps = value, loaded: value => labels.loaded = value
                        })
                        this.#panels.set(key, {state, lifecycle, labels, sent: ""})
                    })
                return true
            }
            case "nam-choose": {
                const panel = this.#panels.get(message.key)
                if (isDefined(panel)) {PluginEditorMenus.pick(panel.state.menu(), message.choice)}
                return true
            }
            case "nam-action": {
                const panel = this.#panels.get(message.key)
                if (!isDefined(panel)) {return true}
                const {state} = panel
                const actions: Record<FrameProtocol.NamAction, Exec> = {
                    previous: () => state.step(-1), next: () => state.step(1), info: state.info, tone3000: state.tone3000, local: state.local
                }
                if (Object.hasOwn(actions, message.action)) {actions[message.action]()}
                return true
            }
            default:
                return false
        }
    }

    // each panel's labels and menu, sent when they changed
    send(): void {
        const logo = PluginFrameNamModels.#logo.source.unwrapOrElse("")
        this.#panels.forEach((panel, key) => {
            const state: FrameProtocol.HostMessage = {
                type: "nam-state", key, logo, ...panel.labels, menu: PluginEditorMenus.dataOf(panel.state.menu())
            }
            const json = JSON.stringify(state)
            if (json === panel.sent) {return}
            panel.sent = json
            this.#send(state)
        })
    }

    terminate(): void {
        this.#panels.forEach(panel => panel.lifecycle.terminate())
        this.#panels.clear()
    }

    // a frame may load no image from the studio, it gets the logo as a data url
    static #loadLogo(): void {
        const logo = PluginFrameNamModels.#logo
        if (logo.loading) {return}
        logo.loading = true
        fetch("images/tone3000.svg")
            .then(response => response.ok ? response.text() : Promise.reject(new Error(`tone3000.svg: ${response.status}`)))
            .then(svg => logo.source = Option.wrap(`data:image/svg+xml,${encodeURIComponent(svg)}`),
                error => {
                    logo.loading = false
                    console.warn(error)
                })
    }
}
