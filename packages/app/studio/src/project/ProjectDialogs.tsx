import {Dialog, DialogHandler} from "@/ui/components/Dialog"
import {ExportConfiguration, ExportStemConfiguration} from "@opendaw/studio-adapters"
import {IconSymbol} from "@opendaw/studio-enums"
import {Surface} from "@/ui/surface/Surface"
import {createElement} from "@opendaw/lib-jsx"
import {DefaultObservableValue, Errors, isDefined, Objects, Terminator, UUID} from "@opendaw/lib-std"
import {StudioService} from "@/service/StudioService"
import {ProjectBrowser} from "@/project/ProjectBrowser"
import {
    EditableExportMetronomeConfiguration,
    EditableExportStemsConfiguration,
    ExportStemsConfigurator
} from "@/service/ExportStemsConfigurator"
import {MixdownSection, Project, ProjectMeta} from "@opendaw/studio-core"
import {MixdownSectionSelector} from "@/ui/components/MixdownSectionSelector"

export namespace ProjectDialogs {
    const stemsSectionKey = new DefaultObservableValue<string>("song")

    export const showSaveDialog = async ({headline, meta}: {
        headline: string,
        meta?: ProjectMeta
    }): Promise<ProjectMeta> => {
        const {resolve, reject, promise} = Promise.withResolvers<ProjectMeta>()
        const inputField: HTMLInputElement = <input className="default" type="text" placeholder="Enter a name"/>
        if (isDefined(meta)) {
            inputField.value = meta.name
            inputField.select()
            inputField.focus()
        }
        const approve = () => {
            const date = new Date().toISOString()
            resolve({
                artist: meta?.artist ?? "",
                name: inputField.value,
                description: meta?.description ?? "",
                tags: meta?.tags ?? [],
                created: meta?.created ?? date,
                modified: date
            })
        }
        const dialog: HTMLDialogElement = (
            <Dialog headline={headline}
                    icon={IconSymbol.FileList}
                    cancelable={true}
                    buttons={[{
                        text: "Save",
                        primary: true,
                        onClick: handler => {
                            handler.close()
                            approve()
                        }
                    }]}>
                <div style={{padding: "1em 0", display: "grid", gridTemplateColumns: "auto 1fr", columnGap: "1em"}}>
                    <div>Name:</div>
                    {inputField}
                </div>
            </Dialog>
        )
        dialog.oncancel = () => reject(Errors.AbortError)
        dialog.onkeydown = event => {
            if (event.code === "Enter") {
                dialog.close()
                approve()
            }
        }
        Surface.get().flyout.appendChild(dialog)
        dialog.showModal()
        return promise
    }

    // The template's name, and whether it also goes to the community (founder, 2026-12-11): Cancel, then "Save to
    // Community" while this studio is connected to the openDAW Community, then Save. Enter saves here.
    export type TemplateChoice = { name: string, share: boolean }

    export const showTemplateNameDialog = async (suggested: string, connected: boolean): Promise<TemplateChoice> => {
        const {resolve, reject, promise} = Promise.withResolvers<TemplateChoice>()
        const inputField: HTMLInputElement = <input className="default" type="text" placeholder="Enter a name"/>
        inputField.value = suggested
        inputField.select()
        inputField.focus()
        const approve = (share: boolean): boolean => {
            const name = inputField.value.trim()
            if (name.length === 0) {return false}
            resolve({name, share})
            return true
        }
        const dialog: HTMLDialogElement = (
            <Dialog headline="Save as Template"
                    icon={IconSymbol.FileList}
                    cancelable={true}
                    onCancel={() => reject(Errors.AbortError)}
                    buttons={[{
                        text: "Cancel",
                        onClick: handler => handler.close()
                    }, ...(connected ? [{
                        text: "Save to Community",
                        onClick: (handler: DialogHandler) => {if (approve(true)) {handler.close()}}
                    }] : []), {
                        text: "Save",
                        primary: true,
                        onClick: handler => {if (approve(false)) {handler.close()}}
                    }]}>
                <div style={{padding: "1em 0", display: "grid", gridTemplateColumns: "auto 1fr", columnGap: "1em"}}>
                    <div>Name:</div>
                    {inputField}
                </div>
            </Dialog>
        )
        dialog.onkeydown = event => {
            if (event.code === "Enter" && approve(false)) {dialog.close()}
        }
        Surface.get().flyout.appendChild(dialog)
        dialog.showModal()
        return promise
    }

    export const showBrowseDialog = async (service: StudioService): Promise<[UUID.Bytes, ProjectMeta]> => {
        const {resolve, reject, promise} = Promise.withResolvers<[UUID.Bytes, ProjectMeta]>()
        const lifecycle = new Terminator()
        const dialog: HTMLDialogElement = (
            <Dialog headline={"Browse Projects"}
                    icon={IconSymbol.FileList}
                    buttons={[{text: "Cancel", onClick: () => dialog.close()}]}
                    cancelable={true} style={{height: "30em"}}>
                <div style={{height: "2em"}}/>
                <ProjectBrowser lifecycle={lifecycle} service={service} select={(result) => {
                    resolve(result)
                    dialog.close()
                }}/>
            </Dialog>
        )
        dialog.oncancel = () => reject("cancel")
        dialog.onkeydown = event => {if (event.code === "Enter") {dialog.close()}}
        Surface.get().flyout.appendChild(dialog)
        dialog.showModal()
        return promise.finally(() => lifecycle.terminate())
    }

    export const showExportStemsDialog = async (project: Project)
        : Promise<{ configuration: ExportConfiguration, section: MixdownSection }> => {
        const {resolve, reject, promise} =
            Promise.withResolvers<{ configuration: ExportConfiguration, section: MixdownSection }>()
        const terminator = new Terminator()
        const sections = MixdownSection.collect(project)
        const sectionModel = new DefaultObservableValue(MixdownSection.find(sections, stemsSectionKey.getValue()))
        const configuration: EditableExportStemsConfiguration = Object
            .fromEntries(project.rootBoxAdapter.audioUnits.adapters()
                .map(unit => ([
                    UUID.toString(unit.uuid),
                    {
                        type: unit.type,
                        label: unit.input.label.unwrap("input.label"),
                        include: !unit.isOutput,
                        includeAudioEffects: true,
                        includeSends: true,
                        useInstrumentOutput: false,
                        fileName: ExportConfiguration.sanitizeFileName(unit.input.label.unwrap("input.label"))
                    }
                ])))
        // Off by default: an export only carries a click when it was asked for.
        const metronome: EditableExportMetronomeConfiguration = {include: false, fileName: "Metronome"}
        const dialog: HTMLDialogElement = (
            <Dialog headline={"Export Stems"}
                    icon={IconSymbol.FileList}
                    style={{maxWidth: "40em"}}
                    buttons={[
                        {
                            text: "Cancel",
                            onClick: () => {
                                dialog.close()
                                reject(Errors.AbortError)
                            }
                        },
                        {
                            text: "Export", onClick: () => {
                                // Keep the exact field set the original code shipped (no
                                // `useInstrumentOutput`) so the rendered output is identical.
                                const stems = Object.fromEntries(
                                    Object.entries(configuration)
                                        .filter(([_, value]) => value.include)
                                        .map(([key, value]) => [key,
                                            Objects.include(value, ...([
                                                "includeAudioEffects",
                                                "includeSends",
                                                "fileName"
                                            ] as const))])) as Record<string, ExportStemConfiguration>
                                // Omitted entirely when unchecked, so the engine keeps the metronome silent
                                // rather than rendering a stem nobody asked for.
                                const section = sectionModel.getValue()
                                stemsSectionKey.setValue(section.key)
                                resolve({
                                    configuration: metronome.include
                                        ? {stems, metronome: {stem: {fileName: metronome.fileName}}}
                                        : {stems},
                                    section
                                })
                                dialog.close()
                            },
                            primary: true
                        }
                    ]}
                    cancelable={true}>
                <MixdownSectionSelector lifecycle={terminator} sections={sections} model={sectionModel}/>
                <ExportStemsConfigurator lifecycle={terminator} configuration={configuration} metronome={metronome}/>
            </Dialog>
        )
        dialog.oncancel = () => reject(Errors.AbortError)
        dialog.onkeydown = event => {if (event.code === "Enter") {dialog.close()}}
        Surface.get().flyout.appendChild(dialog)
        dialog.showModal()
        return promise.finally(() => terminator.terminate())
    }
}