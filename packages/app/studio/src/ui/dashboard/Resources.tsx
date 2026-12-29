import css from "./Resources.sass?inline"
import {Html} from "@opendaw/lib-dom"
import {DefaultObservableValue, Lifecycle, RuntimeNotifier, Terminator} from "@opendaw/lib-std"
import {Promises} from "@opendaw/lib-runtime"
import {createElement, replaceChildren} from "@opendaw/lib-jsx"
import {ProjectBrowser} from "@/project/ProjectBrowser"
import {TemplateBrowser} from "@/project/TemplateBrowser"
import {Dialogs} from "@/ui/components/dialogs"
import {SampleBrowser} from "@/ui/browse/SampleBrowser"
import {SoundfontBrowser} from "@/ui/browse/SoundfontBrowser"
import {WclapBrowser} from "@/ui/browse/WclapBrowser"
import {PluginBrowser} from "@/ui/browse/PluginBrowser"
import {StudioService} from "@/service/StudioService"
import {RadioGroup} from "@opendaw/plugin-ui"
import {Colors} from "@opendaw/studio-enums"
import {DemoProjectsList} from "@/ui/dashboard/DemoProjectsList"
import {TutorialsList} from "@/ui/dashboard/TutorialsList"
import {UpdateBubble} from "@/ui/dashboard/UpdateBubble"
import {WclapUpdates} from "@/service/WclapUpdates"
import {WclapUpdateDialog} from "@/ui/WclapUpdateDialog"
import {OdplugUpdates} from "@/service/OdplugUpdates"
import {OdplugUpdateDialog} from "@/ui/OdplugUpdateDialog"
import {PluginInstalls} from "@/ui/plugins/PluginInstalls"

const className = Html.adoptStyleSheet(css, "Resources")

const enum Scope { Projects, Templates, Tutorials, Demos, Samples, Soundfonts, WebClap, Plugins }

type Construct = {
    lifecycle: Lifecycle
    service: StudioService
}

export const Resources = ({lifecycle, service}: Construct) => {
    const scope = new DefaultObservableValue<Scope>(Scope.Projects)
    return (
        <div className={className}>
            <RadioGroup lifecycle={lifecycle}
                        className="tabs"
                        style={{columnGap: "1em"}}
                        appearance={{activeColor: Colors.orange}}
                        model={scope}
                        elements={[
                            {value: Scope.Projects, element: (<h3>Projects</h3>)},
                            {value: Scope.Templates, element: (<h3>Templates</h3>)},
                            {value: Scope.Tutorials, element: (<h3>Tutorials</h3>)},
                            {value: Scope.Demos, element: (<h3>Demos</h3>)},
                            {value: Scope.Samples, element: (<h3>Samples</h3>)},
                            {value: Scope.Soundfonts, element: (<h3>Soundfonts</h3>)},
                            {value: Scope.WebClap, element: (
                                <h3 className="updatable">WebCLAP<UpdateBubble
                                    lifecycle={lifecycle}
                                    find={() => WclapUpdates.find().then(outdated =>
                                        Array.from(new Set(outdated.map(({successor}) => successor.name))).toSorted())}
                                    open={() => WclapUpdateDialog.open(service)}/></h3>
                                )},
                            {value: Scope.Plugins, element: (
                                <h3 className="updatable">odPlug<UpdateBubble
                                    lifecycle={lifecycle}
                                    find={() => OdplugUpdates.find().then(outdated =>
                                        outdated.map(update => `${update.entry.name} ${OdplugUpdates.labelOf(update)}`).toSorted())}
                                    open={() => OdplugUpdateDialog.open()}
                                    subscribe={PluginInstalls.subscribe}/></h3>
                                )}
                        ]}/>
            <div className="content" onInit={element => {
                const scopeLifeCycle = lifecycle.own(new Terminator())
                lifecycle.own(scope.catchupAndSubscribe(owner => {
                    replaceChildren(element)
                    scopeLifeCycle.terminate()
                    switch (owner.getValue()) {
                        case Scope.Projects:
                            replaceChildren(element, (
                                <ProjectBrowser service={service}
                                                lifecycle={scopeLifeCycle}
                                                select={async ([uuid, meta]) => {
                                                    const handler = Dialogs.processMonolog("Loading...")
                                                    const {status, error} = await Promises.tryCatch(
                                                        service.projectProfileService.load(uuid, meta))
                                                    handler.close()
                                                    if (status === "rejected") {
                                                        console.warn(error)
                                                        RuntimeNotifier.notify({
                                                            message: "Could not load project.", icon: "Warning"
                                                        })
                                                    }
                                                }}
                                                empty={<div className="empty-cta"
                                                            onclick={() => scope.setValue(Scope.Demos)}>
                                                    No projects yet. Start with a demo project.
                                                </div>}/>
                            ))
                            break
                        case Scope.Templates:
                            replaceChildren(element, (
                                <TemplateBrowser service={service}
                                                 lifecycle={scopeLifeCycle}
                                                 select={async ([uuid, meta]) => {
                                                     const handler = Dialogs.processMonolog("Loading...")
                                                     const {status, error} = await Promises.tryCatch(
                                                         service.projectProfileService.openTemplate(uuid, meta))
                                                     handler.close()
                                                     if (status === "rejected") {
                                                         console.warn(error)
                                                         RuntimeNotifier.notify({
                                                             message: "Could not open template.", icon: "Warning"
                                                         })
                                                     }
                                                 }}
                                                 selectCommunity={async ([entry, connection]) => {
                                                     const handler = Dialogs.processMonolog("Loading...")
                                                     const {status, error} = await Promises.tryCatch(
                                                         service.projectProfileService.openCommunityTemplate(entry, connection))
                                                     handler.close()
                                                     if (status === "rejected") {
                                                         console.warn(error)
                                                         RuntimeNotifier.notify({
                                                             message: "Could not open template.", icon: "Warning"
                                                         })
                                                     }
                                                 }}/>
                            ))
                            break
                        case Scope.Tutorials:
                            replaceChildren(element, (
                                <TutorialsList lifecycle={scopeLifeCycle} service={service}/>
                            ))
                            break
                        case Scope.Demos:
                            replaceChildren(element, (
                                <DemoProjectsList lifecycle={scopeLifeCycle} service={service}/>
                            ))
                            break
                        case Scope.Samples:
                            replaceChildren(element, (
                                <SampleBrowser lifecycle={scopeLifeCycle} service={service}/>
                            ))
                            break
                        case Scope.Soundfonts:
                            replaceChildren(element, (
                                <SoundfontBrowser lifecycle={scopeLifeCycle} service={service}/>
                            ))
                            break
                        case Scope.WebClap:
                            replaceChildren(element, (
                                <WclapBrowser lifecycle={scopeLifeCycle} service={service}/>
                            ))
                            break
                        case Scope.Plugins:
                            replaceChildren(element, (
                                <PluginBrowser lifecycle={scopeLifeCycle}/>
                            ))
                            break
                    }
                }))
            }}>
            </div>
        </div>
    )
}
