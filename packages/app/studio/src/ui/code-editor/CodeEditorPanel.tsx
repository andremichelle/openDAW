import css from "./CodeEditorPanel.sass?inline"
import defaultCode from "../devices/audio-effects/werkstatt-default.js?raw"
import {Errors, isDefined, Lifecycle, Nullable, Optional} from "@opendaw/lib-std"
import {Await, createElement} from "@opendaw/lib-jsx"
import {Clipboard, Events, Html, Keyboard, Shortcut} from "@opendaw/lib-dom"
import {MonacoFactory} from "@/monaco/factory"
import {Colors, IconSymbol} from "@opendaw/studio-enums"
import {StudioService} from "@/service/StudioService"
import {ThreeDots} from "@/ui/spinner/ThreeDots"
import {Button} from "@opendaw/plugin-ui"
import {Icon} from "@/ui/components/Icon"
import {Dialogs} from "@/ui/components/dialogs"
import {EditorLoadFailure} from "@/ui/components/EditorLoadFailure"
import {Surface} from "@/ui/surface/Surface"
import {dynamicImportWithRetry} from "@/ui/components/dynamicImportWithRetry"
import {CodeEditorHandler} from "./CodeEditorHandler"
import {ScriptEditorState} from "./ScriptEditorState"
import {EditorHeader} from "./EditorHeader"
import {EntryPointMarkers} from "./EntryPointMarkers"
import {ScriptDialogs} from "@/script/ScriptDialogs"
import {CommunityConnection} from "@/community/CommunityConnection"
import {CommunityScriptDialog} from "@/community/CommunityScriptDialog"
import {CommunityScriptShare} from "@/community/CommunityScriptShare"
import {CommunityScriptTarget} from "@/opendaw-api/CommunityIndex"
import {ScriptEntryPointDocs} from "@/ui/devices/script-entry-points"

const className = Html.adoptStyleSheet(css, "CodeEditorPanel")

const loadMonacoSetup = dynamicImportWithRetry(() => import("./monaco-setup"))

type Construct = {
    lifecycle: Lifecycle
    service: StudioService
}

export const CodeEditorPanel = ({lifecycle, service}: Construct) => {
    let statusText = "Idle"
    let statusType: "idle" | "success" | "error" = "idle"
    const statusLabel: HTMLDivElement = (
        <div className="status idle"
             onclick={() => {
                 if (statusType !== "error") {return}
                 Clipboard.tryWriteText(statusText).then(copied => {
                     if (copied) {Surface.get(statusLabel).toast("Error message copied to clipboard", IconSymbol.Copy)}
                 })
             }}>Idle</div>
    )
    const active = service.activeCodeEditor.unwrapOrNull()
    const state: Nullable<ScriptEditorState> = isDefined(active) && active.type === "script" ? active : null
    const handler: Nullable<CodeEditorHandler> = isDefined(state) ? state.handler : null
    const initialCode = isDefined(state) ? state.initialCode : defaultCode
    const communityTarget: Optional<CommunityScriptTarget> = isDefined(state) ? state.communityTarget : undefined
    const starterPrompt = isDefined(state) ? state.starterPrompt : ""
    const setStatus = (text: string, type: "idle" | "success" | "error") => {
        statusText = text
        statusType = type
        statusLabel.textContent = text
        statusLabel.className = `status ${type}`
    }
    const compileState: {compiling: boolean, compiled: boolean, pendingError: Nullable<string>} =
        {compiling: false, compiled: false, pendingError: null}
    const showError = (message: string) =>
        setStatus(compileState.compiled ? `Successfully compiled, but ${message}` : message, "error")
    const nameSpan: HTMLSpanElement = (<span className="name">Code Editor</span>)
    if (isDefined(handler)) {
        lifecycle.own(handler.name.catchupAndSubscribe(owner => nameSpan.textContent = owner.getValue()))
    }
    return (
        <div className={className}>
            <Await
                factory={() => Promise.all([loadMonacoSetup().then(({monaco}) => monaco)])}
                failure={(props) => EditorLoadFailure(props)}
                loading={() => ThreeDots({style: {color: Colors.orange.toString()}})}
                success={([monaco]) => {
                    const {editor, model, container} = MonacoFactory.create({
                        monaco, lifecycle, language: "javascript",
                        uri: "file:///werkstatt.js", initialCode
                    })
                    if (isDefined(state)) {EntryPointMarkers.install(monaco, editor, model, state.entryPoints, ScriptEntryPointDocs.view, lifecycle)}
                    const compileCode = async () => {
                        if (!isDefined(handler)) {
                            setStatus("No handler connected", "error")
                            return
                        }
                        Object.assign(compileState, {compiling: true, compiled: false, pendingError: null})
                        try {
                            await handler.compile(editor.getValue())
                            compileState.compiled = true
                            if (isDefined(compileState.pendingError)) {
                                showError(compileState.pendingError)
                            } else {
                                setStatus("Successfully compiled", "success")
                            }
                        } catch (reason: unknown) {
                            setStatus(String(reason), "error")
                        } finally {
                            compileState.compiling = false
                        }
                    }
                    if (isDefined(handler)) {
                        lifecycle.own(handler.subscribeErrors(message => {
                            if (compileState.compiling) {
                                compileState.pendingError = message
                            } else {
                                showError(message)
                            }
                        }))
                        lifecycle.own(handler.subscribeCode(code => {
                            if (editor.getValue() !== code) {editor.setValue(code)}
                        }))
                    }
                    editor.addCommand(monaco.KeyMod.Alt | monaco.KeyCode.Enter, () => compileCode().finally())
                    lifecycle.own(Events.subscribe(container, "keydown", event => {
                        if (Keyboard.isControlKey(event) && event.code === "KeyS") {
                            compileCode()
                                .then(() => service.projectProfileService.save().finally())
                                .finally()
                            event.preventDefault()
                            event.stopPropagation()
                        }
                    }, {capture: true}))
                    const close = () => service.closeCodeEditor()
                    return (
                        <div className="content">
                            <EditorHeader lifecycle={lifecycle} onClose={close} closeTooltip="Close editor">
                                {nameSpan}
                                <Button lifecycle={lifecycle}
                                        onClick={compileCode}
                                        appearance={{
                                            tooltip: `Run (${Shortcut.of("Enter", {alt: true}).format()})`,
                                            color: Colors.green,
                                            cursor: "pointer"
                                        }}>
                                    <span>Run</span> <Icon symbol={IconSymbol.Play}/>
                                </Button>
                                <Button lifecycle={lifecycle}
                                        onClick={async () => {
                                            const approved = await Dialogs.approve({
                                                headline: "Run Clipboard",
                                                message: "This will replace all code in the editor with the clipboard content and run it.",
                                                approveText: "Replace & Run",
                                                reverse: true
                                            })
                                            if (!approved) {return}
                                            const text = await Clipboard.readText()
                                            editor.executeEdits("clipboard", [{
                                                range: model.getFullModelRange(),
                                                text
                                            }])
                                            await compileCode()
                                        }}
                                        appearance={{tooltip: "Paste from clipboard and run", cursor: "pointer"}}>
                                    <span>Run Clipboard</span> <Icon symbol={IconSymbol.Paste}/>
                                </Button>
                                {starterPrompt.length > 0 && (
                                    <Button lifecycle={lifecycle}
                                            onClick={() => Clipboard.tryWriteText(starterPrompt)
                                                .then(copied => {
                                                    if (copied) {Surface.get(statusLabel).toast("AI prompt copied to clipboard", IconSymbol.Copy)}
                                                })
                                                .catch(reason => setStatus(String(reason), "error"))}
                                            appearance={{
                                                tooltip: "Copy AI starter prompt to clipboard",
                                                cursor: "pointer"
                                            }}>
                                        <span>Get Prompt</span> <Icon symbol={IconSymbol.Copy}/>
                                    </Button>
                                )}
                                {isDefined(communityTarget) && (
                                    <Button lifecycle={lifecycle}
                                            onClick={() => {
                                                if (!isDefined(handler)) {return}
                                                ScriptDialogs.showCommunityDialog({target: communityTarget})
                                                    .then(({source}) => handler.loadExample(source), (reason: unknown) => {
                                                        if (!Errors.isAbort(reason)) {throw reason}
                                                    })
                                                    .catch((reason: unknown) => setStatus(String(reason), "error"))
                                            }}
                                            appearance={{color: Colors.dark, cursor: "pointer", tooltip: "Browse the scripts of the openDAW commons"}}>
                                        <span>Commons Scripts</span>
                                    </Button>
                                )}
                                {isDefined(communityTarget) && (
                                    // in every studio, connected or not (founder, 2026-12-17)
                                    <Button lifecycle={lifecycle}
                                            onClick={() => {
                                                if (!isDefined(handler)) {return}
                                                CommunityScriptDialog.show({connection: CommunityConnection.current.unwrapOrNull(), kind: communityTarget})
                                                    .then(({source}) => handler.loadExample(source), (reason: unknown) => {
                                                        if (!Errors.isAbort(reason)) {throw reason}
                                                    })
                                                    .catch((reason: unknown) => setStatus(String(reason), "error"))
                                            }}
                                            appearance={{color: Colors.dark, cursor: "pointer", tooltip: "Browse the scripts published on the openDAW Community"}}>
                                        <span>Community Scripts</span>
                                    </Button>
                                )}
                                {isDefined(communityTarget) && (() => {
                                    // sharing only while this studio is connected to the openDAW Community
                                    const holder: HTMLElement = (
                                        <div style={{display: "contents"}}>
                                            <Button lifecycle={lifecycle}
                                                    onClick={() => {
                                                        const connection = CommunityConnection.current.unwrapOrNull()
                                                        if (connection === null) {return}
                                                        CommunityScriptShare.share(communityTarget, editor.getValue(),
                                                            nameSpan.textContent ?? "", connection)
                                                            .catch((reason: unknown) => setStatus(String(reason), "error"))
                                                    }}
                                                    appearance={{color: Colors.dark, cursor: "pointer", tooltip: "Share this script on the openDAW Community"}}>
                                                <span>Share on Community</span>
                                            </Button>
                                        </div>
                                    )
                                    lifecycle.own(CommunityConnection.current.catchupAndSubscribe(connection =>
                                        holder.style.display = connection.nonEmpty() ? "contents" : "none"))
                                    return holder
                                })()}
                            </EditorHeader>
                            {container}
                            {statusLabel}
                        </div>
                    )
                }}/>
        </div>
    )
}
