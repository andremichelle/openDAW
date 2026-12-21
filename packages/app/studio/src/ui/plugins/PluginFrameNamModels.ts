import {Exec, Func, Option, Procedure, Terminable} from "@opendaw/lib-std"
import {Field, PointerField} from "@opendaw/lib-box"
import {PluginDevices} from "@opendaw/studio-adapters"
import {FrameProtocol} from "@opendaw/plugin-frame"
import {StudioService} from "@/service/StudioService"
import {PluginEditorMenus} from "@/ui/plugins/PluginEditorMenus"
import {PluginFramePanels} from "@/ui/plugins/PluginFramePanels"
import {NamModelState} from "@/ui/plugins/neural-amp/NamModelState"

type State = Extract<FrameProtocol.HostMessage, { type: "nam-state" }>
type Labels = { pack: State["pack"], model: State["model"], steps: State["steps"], loaded: boolean }
type Panel = { readonly key: string, readonly state: NamModelState.State, readonly labels: Labels }

// The Neural Amp Modeler panels a frame shows: the studio browses and downloads, sends labels and the model menu
export class PluginFrameNamModels implements Terminable {
    static readonly #logo: { source: Option<string>, loading: boolean } = {source: Option.None, loading: false}

    readonly #service: StudioService
    readonly #fieldAt: Func<string, Option<Field>>
    readonly #panels: PluginFramePanels<Panel>

    constructor(service: StudioService,
                send: Procedure<FrameProtocol.HostMessage>,
                fieldAt: Func<string, Option<Field>>) {
        this.#service = service
        this.#fieldAt = fieldAt
        this.#panels = new PluginFramePanels(send)
    }

    // false for any other message
    receive(message: FrameProtocol.FrameMessage): boolean {
        switch (message.type) {
            case "nam-watch": {
                const {key, watch} = message
                this.#panels.watch(key, watch, lifecycle => this.#fieldAt(key)
                    .flatMap(field => field instanceof PointerField && PluginDevices.isNeuralAmpModel(field) ? Option.wrap(field) : Option.None)
                    .map(pointer => {
                        PluginFrameNamModels.#loadLogo()
                        const {boxGraph, editing} = this.#service.project
                        const state = NamModelState.create(lifecycle, boxGraph, editing, pointer)
                        const labels: Labels = {
                            pack: undefined, model: {text: "", empty: true}, steps: {previous: false, next: false}, loaded: false
                        }
                        state.bind({
                            pack: value => labels.pack = value, model: value => labels.model = value,
                            steps: value => labels.steps = value, loaded: value => labels.loaded = value
                        })
                        return {key, state, labels}
                    }))
                return true
            }
            case "nam-choose":
                this.#panels.get(message.key).ifSome(panel => PluginEditorMenus.pick(panel.state.menu(), message.choice))
                return true
            case "nam-action":
                this.#panels.get(message.key).ifSome(({state}) => {
                    const actions: Record<FrameProtocol.NamAction, Exec> = {
                        previous: () => state.step(-1), next: () => state.step(1), info: state.info, tone3000: state.tone3000, local: state.local
                    }
                    if (Object.hasOwn(actions, message.action)) {actions[message.action]()}
                })
                return true
            default:
                return false
        }
    }

    // each panel's labels and menu, sent when they changed
    send(): void {
        const logo = PluginFrameNamModels.#logo.source.unwrapOrElse("")
        this.#panels.send(panel => ({
            type: "nam-state", key: panel.key, logo, ...panel.labels, menu: PluginEditorMenus.dataOf(panel.state.menu())
        }))
    }

    terminate(): void {this.#panels.terminate()}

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
