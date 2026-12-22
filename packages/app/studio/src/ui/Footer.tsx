import css from "./Footer.sass?inline"
import {createElement, Frag, LocalLink, replaceChildren, RouteLocation} from "@opendaw/lib-jsx"
import {isDefined, isNotNull, isNull, Lifecycle, Nullable, Option, RuntimeNotifier, Terminator, TimeSpan} from "@opendaw/lib-std"
import {StudioService} from "@/service/StudioService"
import {CommunityConnection} from "@/community/CommunityConnection"
import {CommunityStatus} from "@/community/CommunityStatus"
import {PublishProject} from "@/community/PublishProject"
import {MenuToggle} from "@/ui/components/MenuToggle"
import {Icon} from "@/ui/components/Icon"
import {Surface} from "@/ui/surface/Surface"
import {AnimationFrame, Events, Html} from "@opendaw/lib-dom"
import {Runtime} from "@opendaw/lib-runtime"
import {FooterLabel} from "@/service/FooterLabel"
import {MenuItem, ProjectMeta, StudioPreferences} from "@opendaw/studio-core"
import {Colors, IconSymbol} from "@opendaw/studio-enums"
import {AudioData} from "@opendaw/lib-dsp"
import {FooterItem} from "@/ui/FooterItem"
import {EngineAddresses} from "@opendaw/studio-adapters"
import {LatencyWarning} from "@/ui/LatencyWarning"
import {StorageUsage} from "@/storage/StorageUsage"

const className = Html.adoptStyleSheet(css, "footer")

type Construct = { lifecycle: Lifecycle, service: StudioService }

const dismissibleWarning = (anchor: HTMLElement, message: string, href: string, label: string) => {
    const state: { warning: Nullable<HTMLElement>, dismissed: boolean } = {warning: null, dismissed: false}
    const hide = () => {
        state.warning?.remove()
        state.warning = null
    }
    const show = () => {
        if (isNotNull(state.warning) || state.dismissed) {return}
        const warning: HTMLElement = (
            <LatencyWarning anchor={anchor} message={message} href={href} label={label} dismiss={() => {
                state.dismissed = true
                hide()
            }}/>
        )
        state.warning = warning
        anchor.appendChild(warning)
    }
    return {show, hide}
}

const disconnectCommunity = async (): Promise<void> => {
    const connection = CommunityConnection.current.unwrapOrNull()
    if (isNull(connection)) {return}
    const name = CommunityStatus.current.mapOr(status => status.displayName, `@${connection.handle}`)
    const approved = await RuntimeNotifier.approve({
        headline: "Disconnect?",
        message: `This browser stops publishing to the openDAW Community as ${name}, and the connection is removed from the community's Settings.`,
        approveText: "Disconnect"
    })
    if (!approved) {return}
    const revoked = await CommunityStatus.revoke(connection)
    CommunityConnection.disconnect()
    if (!revoked) {
        await RuntimeNotifier.info({
            headline: "Disconnected",
            message: "This browser is disconnected, but the openDAW Community could not be reached. Remove the connection in the community's Settings → Publishing."
        })
    }
}

// saves the open project first (a new one asks for a name), as Project Info's Community button does
const publishOpenProject = async (service: StudioService): Promise<void> => {
    await service.projectProfileService.save()
    const saved = service.projectProfileService.getValue()
        .flatMap(profile => profile.saved() && !profile.hasUnsavedChanges() ? Option.wrap(profile) : Option.None)
    if (saved.isEmpty()) {return}
    return PublishProject.run(saved.unwrap())
}

export const Footer = ({lifecycle, service}: Construct) => {
    const {audioContext, buildInfo, engine, projectProfileService} = service
    return (
        <footer className={className}>
            <FooterItem title="Community" className="community" onInit={({component, value}) => {
                const name: HTMLElement = <span/>
                const bell: SVGSVGElement = <Icon symbol={IconSymbol.Bell} className="bell hidden"/>
                replaceChildren(value, name, bell)
                const update = () => {
                    const unread = CommunityStatus.current.mapOr(status => status.unread, 0)
                    name.textContent = CommunityStatus.current.mapOr(status => status.displayName,
                        CommunityConnection.current.mapOr(connection => `@${connection.handle}`, ""))
                    bell.classList.toggle("hidden", unread === 0)
                    component.title = `${unread === 0 ? "" : `${unread} new notification${unread === 1 ? "" : "s"}. `}Click for your openDAW Community menu`
                    component.classList.toggle("hidden", CommunityConnection.current.isEmpty())
                }
                lifecycle.ownAll(
                    CommunityStatus.start(),
                    CommunityConnection.current.catchupAndSubscribe(update),
                    CommunityStatus.current.catchupAndSubscribe(update),
                    // one dropdown (founder, 2026-12-12): the profile, publishing the open project (so a member who
                    // forgot where it lives finds it here), and disconnecting, apart below a line
                    MenuToggle.install(component, MenuItem.root().setRuntimeChildrenProcedure(parent =>
                        CommunityConnection.current.ifSome(connection => parent.addMenuItem(
                            MenuItem.default({label: "Open my profile"})
                                .setTriggerProcedure(() => window.open(CommunityStatus.profileUrl(connection),
                                    "_blank", "noopener")),
                            MenuItem.default({label: "Publish this project", hidden: !service.hasProfile})
                                .setTriggerProcedure(() => void publishOpenProject(service)),
                            MenuItem.default({label: "Disconnect studio", separatorBefore: true})
                                .setTriggerProcedure(() => void disconnectCommunity())))), {vertical: "up"}))
            }}/>
            <FooterItem title="Online" onInit={({value}) => {
                const updateOnline = () => value.textContent = navigator.onLine ? "Yes" : "No"
                lifecycle.ownAll(
                    Events.subscribe(window, "online", updateOnline),
                    Events.subscribe(window, "offline", updateOnline))
                updateOnline()
            }}/>
            <FooterItem title="Agent" className="agent" minWidth="10ch" onInit={({component, value}) => {
                const {agentConnection} = service
                lifecycle.ownAll(
                    agentConnection.state.catchupAndSubscribe(owner => {
                        const state = owner.getValue()
                        value.textContent = state === "connected" ? "Connected" : "Connecting"
                        component.title = state === "connected" ? "Click to disconnect the agent" : "Click to cancel"
                        component.classList.toggle("connected", state === "connected")
                        component.classList.toggle("hidden", state === "off")
                    }),
                    Events.subscribe(component, "click", async () => {
                        if (agentConnection.state.getValue() === "connected") {
                            const approved = await RuntimeNotifier.approve({
                                headline: "Disconnect Agent",
                                message: "The agent can no longer read or change your project until you connect it again.",
                                approveText: "Disconnect",
                                cancelText: "Cancel",
                                origin: component
                            })
                            if (!approved) {return}
                        }
                        agentConnection.disconnect()
                    }))
            }}/>
            <FooterItem className="name" title="Project"
                        onInit={({component, value}) => {
                            const profileLifecycle = lifecycle.own(new Terminator())
                            lifecycle.ownAll(
                                Events.subscribeDblDwn(component, event => {
                                    const optProfile = projectProfileService.getValue()
                                    if (optProfile.isEmpty()) {return}
                                    const profile = optProfile.unwrap()
                                    const name = profile.meta.name
                                    if (isDefined(name)) {
                                        Surface.get(component).requestFloatingTextInput(event, name)
                                            .then(name => profile.updateMetaData("name", name))
                                    }
                                }),
                                projectProfileService.catchupAndSubscribe(optProfile => {
                                    profileLifecycle.terminate()
                                    if (optProfile.nonEmpty()) {
                                        const profile = optProfile.unwrap()
                                        const observer = (meta: ProjectMeta) => value.textContent = meta.name
                                        profileLifecycle.own(profile.subscribeMetaData(observer))
                                        observer(profile.meta)
                                    } else {
                                        value.textContent = "⏏︎"
                                    }
                                }))
                        }}/>
            <FooterItem title="SampleRate">{`${audioContext.sampleRate / 1000}k`}</FooterItem>
            <FooterItem title="Output" minWidth="6ch"
                        onInit={({component, value}) => {
                            const threshold = () =>
                                StudioPreferences.settings.engine["latency-warning-threshold"] / 1000.0
                            const {show, hide} = dismissibleWarning(component,
                                "High output latency", "/manuals/latency", "How to reduce it")
                            lifecycle.ownAll(
                                Runtime.scheduleInterval(() => {
                                    const outputLatency = audioContext.outputLatency
                                    if (outputLatency > 0.0) {
                                        value.textContent = `${(outputLatency * 1000.0).toFixed(1)}ms`
                                        value.style.color = outputLatency > threshold()
                                            ? Colors.orange.toString() : ""
                                    }
                                    if (outputLatency > threshold()) {show()} else {hide()}
                                }, 1000),
                                {terminate: hide}
                            )
                        }}>N/A</FooterItem>
            <FooterItem title="PDC" minWidth="6ch"
                        onInit={({component, value}) => {
                            const {show, hide} = dismissibleWarning(component,
                                "Delay compensation capped at 100 ms", "/manuals/delay-compensation", "Learn more")
                            lifecycle.ownAll(
                                engine.compensationLatency.catchupAndSubscribe(owner => {
                                    const seconds = owner.getValue()
                                    component.classList.toggle("hidden", seconds <= 0.0)
                                    value.textContent = `${(seconds * 1000.0).toFixed(1)}ms`
                                }),
                                engine.compensationExceeded.catchupAndSubscribe(owner =>
                                    value.style.color = owner.getValue() ? Colors.orange.toString() : ""),
                                Runtime.scheduleInterval(() => {
                                    const visible = component.isConnected && !component.classList.contains("hidden")
                                    if (visible && engine.compensationExceeded.getValue()) {show()} else {hide()}
                                }, 1000),
                                {terminate: hide}
                            )
                        }}>0.0ms</FooterItem>
            <FooterItem title="CPU Load" minWidth="4ch"
                        onInit={({component, value}) => {
                            lifecycle.own(engine.preferences.catchupAndSubscribe(enabled => {
                                component.classList.toggle("hidden", !enabled)
                            }, "debug", "dspLoadMeasurement"))
                            lifecycle.own(engine.cpuLoad.catchupAndSubscribe(owner => {
                                const percent = Math.min(owner.getValue(), 100)
                                value.textContent = `${percent}%`
                                value.style.color = percent >= 100 ? Colors.red.toString()
                                    : percent > 75 ? Colors.orange.toString() : ""
                            }))
                        }}>0%</FooterItem>
            <FooterItem title="Memory" minWidth="7ch"
                        onInit={({value}) => {
                            const runtime = lifecycle.own(new Terminator())
                            const megabytes = (bytes: number) => (bytes / (1024 * 1024)).toFixed(0)
                            lifecycle.own(projectProfileService.catchupAndSubscribe(optProfile => {
                                runtime.terminate()
                                if (optProfile.isEmpty()) {
                                    value.textContent = "N/A"
                                    return
                                }
                                const {project} = optProfile.unwrap()
                                runtime.own(project.liveStreamReceiver
                                    .subscribeFloats(EngineAddresses.HEAP, values =>
                                        value.textContent =
                                            `${megabytes(values[0])}/${megabytes(values[2])}M`))
                            }))
                        }}>N/A</FooterItem>
            <FooterItem title="Storage" minWidth="11ch" className="clickable"
                        onInit={({component, value}) => {
                            const render = () => {
                                if (StorageUsage.isScanning().getValue()) {
                                    value.textContent = "scanning..."
                                    value.style.color = ""
                                    return
                                }
                                StorageUsage.observable().match({
                                    none: () => {
                                        value.textContent = "N/A"
                                        value.style.color = ""
                                    },
                                    some: bytes => {
                                        value.textContent = StorageUsage.format(bytes)
                                        value.style.color = StorageUsage.isCritical(bytes) ? Colors.red.toString() : ""
                                    }
                                })
                            }
                            lifecycle.ownAll(
                                StorageUsage.observable().catchupAndSubscribe(render),
                                StorageUsage.isScanning().subscribe(render),
                                Runtime.scheduleInterval(() => {
                                    if (document.visibilityState === "visible") {StorageUsage.refresh().finally()}
                                }, 60_000),
                                Events.subscribe(component, "click", () => RouteLocation.get().navigateTo("/storage")))
                            component.title = "Browser storage used by openDAW, click to clean up"
                            StorageUsage.refresh().finally()
                        }}>N/A</FooterItem>
            <FooterItem title="FPS"
                        onInit={({component, value}) => {
                            const lifeSpan = lifecycle.own(new Terminator())
                            lifecycle.own(StudioPreferences.catchupAndSubscribe(show => {
                                component.classList.toggle("hidden", !show)
                                if (show) {
                                    let frame = 0 | 0
                                    let lastTime = Date.now()
                                    lifeSpan.own(AnimationFrame.add(() => {
                                        if (Date.now() - lastTime >= 1000) {
                                            value.textContent = String(frame)
                                            lastTime = Date.now()
                                            frame = 0
                                        } else {frame++}
                                    }))
                                } else {
                                    lifeSpan.terminate()
                                }
                            }, "debug", "footer-show-fps-meter"))
                        }}>0</FooterItem>
            <FooterItem title="Samples (GC)"
                        onInit={({component, value}) => {
                            const lifeSpan = lifecycle.own(new Terminator())
                            lifecycle.own(StudioPreferences.catchupAndSubscribe(show => {
                                component.classList.toggle("hidden", !show)
                                if (show) {
                                    lifeSpan.own(Runtime.scheduleInterval(() => {
                                        value.textContent = AudioData.count().toString()
                                    }, 1000))
                                } else {
                                    lifeSpan.terminate()
                                }
                            }, "debug", "footer-show-samples-memory"))
                        }}>0</FooterItem>
            <div style={{display: "contents"}}
                 onInit={element => {
                     const lifeSpan = lifecycle.own(new Terminator())
                     lifecycle.own(StudioPreferences.catchupAndSubscribe(show => {
                         element.classList.toggle("hidden", !show)
                         if (show) {
                             replaceChildren(element, (
                                 <Frag>
                                     <FooterItem title="Build Version">{buildInfo.uuid}</FooterItem>
                                     <FooterItem title="Build Time"
                                                 onInit={({value}) => {
                                                     const buildDateMillis = new Date(buildInfo.date).getTime()
                                                     const update = () => value.textContent =
                                                         TimeSpan.millis(buildDateMillis - new Date().getTime()).toUnitString()
                                                     lifeSpan.own(Runtime.scheduleInterval(update, 1000))
                                                     update()
                                                 }}/>
                                 </Frag>
                             ))
                         } else {
                             replaceChildren(element)
                             lifeSpan.terminate()
                         }
                     }, "debug", "footer-show-build-infos"))
                 }}/>
            <div style={{display: "contents"}}
                 onInit={element => service.registerFooter((): FooterLabel => {
                     let titleRef!: HTMLElement
                     let valueRef!: HTMLElement
                     const item: HTMLElement = <FooterItem title="" onInit={({title, value}) => {
                         titleRef = title
                         valueRef = value
                     }}/>
                     element.appendChild(item)
                     return {
                         setTitle: (text: string) => titleRef.textContent = text,
                         setValue: (text: string) => valueRef.textContent = text,
                         terminate: () => {if (item.isConnected) {item.remove()}}
                     } satisfies FooterLabel
                 })}/>
            <div style={{flex: "1"}}/>
            <div style={{color: Colors.cream.toString()}}>
                <LocalLink href="/privacy">Privacy</LocalLink> · <LocalLink href="/imprint">Imprint</LocalLink>
            </div>
        </footer>
    )
}