import css from "./PreferencesPage.sass?inline"
import {createElement, PageContext, PageFactory} from "@opendaw/lib-jsx"
import {StudioService} from "@/service/StudioService.ts"
import {BackButton} from "@/ui/pages/BackButton"
import {Files, Html, ShortcutDefinitions} from "@opendaw/lib-dom"
import {PreferencePanel} from "@/ui/PreferencePanel"
import {FilePickerAcceptTypes, RegionColorDefaults, StudioPreferences} from "@opendaw/studio-core"
import {TrackType} from "@opendaw/studio-adapters"
import {StudioShortcutManager} from "@/service/StudioShortcutManager"
import {Errors, Notifier, Objects} from "@opendaw/lib-std"
import {ShortcutManagerView} from "@/ui/components/ShortcutManagerView"
import {ShortcutSheet} from "@/ui/components/ShortcutSheet"
import {Button} from "@opendaw/plugin-ui"
import {Colors} from "@opendaw/studio-enums"
import {Promises} from "@opendaw/lib-runtime"
import {PreferencesPageLabels} from "@/ui/pages/PreferencesPageLabels"

const className = Html.adoptStyleSheet(css, "PreferencesPage")

export const PreferencesPage: PageFactory<StudioService> = ({lifecycle, service}: PageContext<StudioService>) => {
    // this is for the shortcuts panel
    const updateNotifier = new Notifier<void>()
    const contexts: StudioShortcutManager.ShortcutsMap = {}
    Objects.entries(StudioShortcutManager.contexts()).forEach(([key, shortcuts]) =>
        contexts[key] = ShortcutDefinitions.copy(shortcuts.workingDefinition))
    const clearTracks = (types: ReadonlyArray<TrackType>) => service.optProject.ifSome(({editing, boxGraph}) =>
        editing.modify(() => types.forEach(type => RegionColorDefaults.clearTracks(boxGraph, type))))
    const resetRegionColors = () => service.optProject.match({
        none: () => RegionColorDefaults.reset(),
        some: ({editing}) => editing.modify(() => {
            RegionColorDefaults.reset()
            clearTracks(RegionColorDefaults.Types)
        })
    })
    lifecycle.ownAll(
        StudioPreferences.subscribe(() => clearTracks([TrackType.Audio]), "region-colors", "audio"),
        StudioPreferences.subscribe(() => clearTracks([TrackType.Notes]), "region-colors", "notes"),
        StudioPreferences.subscribe(() => clearTracks([TrackType.Value]), "region-colors", "automation"))
    return (
        <div className={className}>
            <BackButton lifecycle={lifecycle} service={service}/>
            <h1>Preferences</h1>
            <div className="sections">
                <section>
                    <div className="header">
                        <h2>Studio UI</h2>
                        <span>(Changes are applied immediately)</span>
                    </div>
                    <PreferencePanel lifecycle={lifecycle}
                                     preferences={StudioPreferences}
                                     labels={PreferencesPageLabels.StudioSettingsLabels}
                                     options={PreferencesPageLabels.StudioSettingsOptions}
                                     dropdowns={PreferencesPageLabels.StudioSettingsDropdowns}
                                     actions={{"region-colors": {label: "DEFAULT", run: resetRegionColors}}}/>
                </section>
                <section>
                    <div className="header">
                        <h2>Audio Engine</h2>
                        <span>(Changes are applied immediately)</span>
                    </div>
                    <div className="engine-variant">
                    </div>
                    <PreferencePanel lifecycle={lifecycle}
                                     preferences={service.engine.preferences}
                                     labels={PreferencesPageLabels.EngineSettingsLabels}
                                     options={PreferencesPageLabels.EngineSettingsOptions}/>
                </section>
                <section>
                    <div className="shortcuts">
                        <h2>Shortcuts</h2>
                        <div className="buttons">
                            <Button lifecycle={lifecycle} onClick={() => {
                                Objects.entries(StudioShortcutManager.contexts()).forEach(([key, {workingDefinition}]) =>
                                    ShortcutDefinitions.copyInto(contexts[key], workingDefinition))
                                StudioShortcutManager.store()
                            }} appearance={{cursor: "pointer", color: Colors.purple}}>APPLY</Button>
                            <Button lifecycle={lifecycle} onClick={() => {
                                Objects.entries(StudioShortcutManager.contexts()).forEach(([key, {factory}]) =>
                                    contexts[key] = ShortcutDefinitions.copy(factory))
                                updateNotifier.notify()
                            }} appearance={{cursor: "pointer", color: Colors.cream}}>FACTORY</Button>
                            <Button lifecycle={lifecycle} onClick={() => {
                                Objects.entries(StudioShortcutManager.contexts()).forEach(([key, {workingDefinition}]) =>
                                    contexts[key] = ShortcutDefinitions.copy(workingDefinition))
                                updateNotifier.notify()
                            }} appearance={{cursor: "pointer", color: Colors.cream}}>RESET</Button>
                            <Button lifecycle={lifecycle} onClick={async () => {
                                const {status, value: jsonString, error} = await Promises
                                    .tryCatch(Files.open({types: [FilePickerAcceptTypes.JsonFileType]})
                                        .then(([file]) => file.text()))
                                if (status === "resolved") {
                                    StudioShortcutManager.fromJSONString(contexts, jsonString)
                                    updateNotifier.notify()
                                } else {
                                    console.warn(error)
                                }
                            }} appearance={{cursor: "pointer", color: Colors.green}}>LOAD</Button>
                            <Button lifecycle={lifecycle} onClick={() => StudioShortcutManager.toJSONString(contexts)
                                .ifSome(async jsonString => {
                                    const {status, error} = await Promises.tryCatch(Files.save(
                                        new TextEncoder().encode(jsonString).buffer, {suggestedName: "openDAW.shortcuts.json"}))
                                    if (status === "rejected" && !Errors.isAbort(error)) {console.warn(error)}
                                })}
                                    appearance={{cursor: "pointer", color: Colors.green}}>SAVE</Button>
                            <Button lifecycle={lifecycle} onClick={() => ShortcutSheet.open(contexts)}
                                    appearance={{cursor: "pointer", color: Colors.cream, tooltip: "Open the shortcuts as a printable page"}}>PRINT</Button>
                        </div>
                    </div>
                    <ShortcutManagerView lifecycle={lifecycle}
                                         contexts={contexts}
                                         updateNotifier={updateNotifier}/>
                </section>
            </div>
        </div>
    )
}