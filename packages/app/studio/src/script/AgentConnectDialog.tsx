import css from "./AgentConnectDialog.sass?inline"
import {DefaultObservableValue, isDefined, MutableObservableOption, Terminator} from "@opendaw/lib-std"
import {Browser, Clipboard, Html} from "@opendaw/lib-dom"
import {createElement} from "@opendaw/lib-jsx"
import {Colors, IconSymbol} from "@opendaw/studio-enums"
import {Dialog} from "@/ui/components/Dialog"
import {Button, RadioGroup} from "@opendaw/plugin-ui"
import {Icon} from "@/ui/components/Icon"
import {openManual} from "@/ui/manuals"
import {Surface} from "@/ui/surface/Surface"
import {AgentConnection, AgentRelayMode} from "@/script/AgentConnection"

const className = Html.adoptStyleSheet(css, "AgentConnectDialog")

export namespace AgentConnectDialog {
    const TokenTimeoutMillis = 5000
    const Unreachable = Browser.isLocalHost()
        ? "Relay not running: npm run dev -w agent-relay"
        : "The openDAW server is not reachable."
    const Quiet = Browser.isWindows() ? ">$null 2>&1" : ">/dev/null 2>&1"
    const removeEverywhere = (name: string): string =>
        `claude mcp remove -s local ${name} ${Quiet}; claude mcp remove -s user ${name} ${Quiet};`
    const LocalCommand = `${removeEverywhere("opendaw-local")} claude mcp add -s user opendaw-local -- npx -y @opendaw/mcp-relay`

    const serverCommand = (token: string): string =>
        `${removeEverywhere("opendaw")} claude mcp add -s user --transport http opendaw ${AgentConnection.ServerMcpUrl} --header "Authorization: Bearer ${token}"`

    export const show = (connection: AgentConnection): void => {
        const lifecycle = new Terminator()
        const mode = new DefaultObservableValue<AgentRelayMode>(connection.mode.getValue())
        const noRenew = new DefaultObservableValue<boolean>(true)
        const progress = new MutableObservableOption<string>()
        const copy = async (text: string, origin: Element) => {
            const copied = await Clipboard.tryWriteText(text)
            if (copied) {Surface.get(origin).toast("Command copied to clipboard", IconSymbol.Copy)}
        }
        const awaitToken = (): Promise<boolean> => new Promise(resolve => {
            const timer = window.setTimeout(() => {
                subscription.terminate()
                resolve(false)
            }, TokenTimeoutMillis)
            const subscription = connection.token.subscribe(option => {
                if (option.isEmpty()) {return}
                clearTimeout(timer)
                subscription.terminate()
                resolve(true)
            })
        })
        const awaitConnected = (): Promise<boolean> => new Promise(resolve => {
            if (connection.state.getValue() === "connected") {
                resolve(true)
                return
            }
            const timer = window.setTimeout(() => {
                subscription.terminate()
                resolve(false)
            }, TokenTimeoutMillis)
            const subscription = connection.state.subscribe(owner => {
                if (owner.getValue() !== "connected") {return}
                clearTimeout(timer)
                subscription.terminate()
                resolve(true)
            })
        })
        const ensureServer = (): void => {
            if (connection.mode.getValue() !== "server" || connection.state.getValue() === "off") {
                connection.connect("server")
            }
        }
        const renewToken = async () => {
            progress.wrap("Connecting...")
            ensureServer()
            if (!await awaitConnected()) {
                progress.wrap(Unreachable)
                return
            }
            progress.clear()
            connection.renew()
        }
        const copyServerCommand = async (origin: Element) => {
            if (connection.token.isEmpty()) {
                progress.wrap("Connecting...")
                ensureServer()
                if (!await awaitToken()) {
                    progress.wrap(Unreachable)
                    return
                }
                progress.clear()
            }
            await connection.token.match({
                none: () => Promise.resolve(),
                some: ({token}) => copy(serverCommand(token), origin)
            })
        }
        const localField: HTMLInputElement = (
            <input className="default input command" type="text" readOnly={true} value={LocalCommand}/>
        )
        const expiry: HTMLElement = <span className="note"/>
        const serverPanel: HTMLElement = (
            <div className="panel">
                <span className="note">Data passes through the openDAW server, nothing is stored.</span>
                <label>Copy the command and run it once in your terminal</label>
                {expiry}
                <div className="buttons">
                    <Button lifecycle={lifecycle}
                            onClick={() => copyServerCommand(expiry).finally()}
                            appearance={{framed: true, tooltip: "Contains your personal token, keep it private"}}>
                        <span>Copy Command</span>
                    </Button>
                    <Button lifecycle={lifecycle} disabled={noRenew} onClick={() => renewToken().finally()}
                            appearance={{framed: true, tooltip: "Replace the token, the old command stops working"}}>
                        <span>New Token</span>
                    </Button>
                </div>
            </div>
        )
        const localPanel: HTMLElement = (
            <div className="panel">
                <span className="note">Runs on this computer, nothing leaves it.</span>
                <label>Run this once in your terminal</label>
                <div className="row">
                    {localField}
                    <Button lifecycle={lifecycle} onClick={() => copy(localField.value, localField).finally()}
                            appearance={{framed: true}}>
                        <span>Copy</span>
                    </Button>
                </div>
            </div>
        )
        const update = () => {
            const server = mode.getValue() === "server"
            const token = connection.token.unwrapOrNull()
            serverPanel.classList.toggle("inactive", !server)
            localPanel.classList.toggle("inactive", server)
            expiry.textContent = progress.unwrapOrElse(() => isDefined(token)
                ? `Your token is valid until ${new Date(token.expires).toLocaleDateString()}.`
                : "Copy Command connects and creates your personal token.")
            noRenew.setValue(!isDefined(token))
        }
        lifecycle.ownAll(
            mode.subscribe(update),
            connection.token.subscribe(update),
            progress.subscribe(update),
            connection.state.subscribe(owner => {
                if (owner.getValue() === "connected") {progress.clear()}
                update()
            }),
            connection.mode.subscribe(update)
        )
        const dialog: HTMLDialogElement = (
            <Dialog headline="Connect Agent"
                    icon={IconSymbol.Robot}
                    cancelable={true}
                    leading={
                        <Button lifecycle={lifecycle} onClick={() => openManual("/manuals/connect-ai-agent")}
                                appearance={{color: Colors.gray, tooltip: "Open the manual"}}>
                            <Icon symbol={IconSymbol.Help}/><span>Manual</span>
                        </Button>
                    }
                    buttons={[
                        {text: "Done", onClick: handler => handler.close()},
                        {
                            text: "Connect", primary: true, onClick: handler => {
                                connection.connect(mode.getValue())
                                handler.close()
                            }
                        }
                    ]}>
                <div className={className}>
                    <p>An AI agent like Claude Code writes and runs scripts in this studio.</p>
                    <RadioGroup lifecycle={lifecycle}
                                className="mode"
                                model={mode}
                                elements={[
                                    {value: "server", element: <span>openDAW Server</span>},
                                    {value: "local", element: <span>Local Relay</span>}
                                ]}/>
                    <div className="panels">
                        {serverPanel}
                        {localPanel}
                    </div>
                </div>
            </Dialog>
        )
        dialog.addEventListener("close", () => lifecycle.terminate())
        update()
        Surface.get().flyout.appendChild(dialog)
        dialog.showModal()
    }
}
