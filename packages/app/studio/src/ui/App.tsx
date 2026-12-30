import {isDefined, Terminator} from "@opendaw/lib-std"
import {createElement, Frag, RouteLocation, Router} from "@opendaw/lib-jsx"
import {WorkspacePage} from "@/ui/workspace/WorkspacePage.tsx"
import {StudioService} from "@/service/StudioService.ts"
import {ComponentsPage} from "@/ui/pages/ComponentsPage.tsx"
import {IconsPage} from "@/ui/pages/IconsPage.tsx"
import {AutomationPage} from "@/ui/pages/AutomationPage.tsx"
import {SampleUploadPage} from "@/ui/pages/SampleUploadPage.tsx"
import {Footer} from "@/ui/Footer"
import {RoomStatus} from "@/ui/RoomStatus"
import {ChatOverlay} from "@/ui/ChatOverlay"
import {ColorsPage} from "@/ui/pages/ColorsPage"
import {Header} from "@/ui/header/Header"
import {ErrorsPage} from "@/ui/pages/ErrorsPage.tsx"
import {ImprintPage} from "@/ui/pages/ImprintPage.tsx"
import {GraphPage} from "@/ui/pages/GraphPage"
import {SignalGraphPage} from "@/ui/pages/SignalGraphPage"
import {CodeEditorPage} from "@/ui/pages/CodeEditorPage"
import {OpenBundlePage} from "@/ui/pages/OpenBundlePage"
import {CommunityConnectPage, CommunityConnectRoute} from "@/ui/pages/CommunityConnectPage"
import {OpenProjectPage} from "@/ui/pages/OpenProjectPage"
import {OpenTemplatePage} from "@/ui/pages/OpenTemplatePage"
import {DashboardPage} from "@/ui/pages/stats/DashboardPage"
import {PrivacyPage} from "@/ui/pages/PrivacyPage"
import {ManifestoPage} from "@/ui/pages/ManifestoPage"
import {ChangelogPage} from "@/ui/pages/ChangelogPage"
import {PreferencesPage} from "@/ui/pages/PreferencesPage"
import {StoragePage} from "@/ui/pages/StoragePage"
import {SampleFormatsPage} from "@/ui/pages/SampleFormatsPage"
import {TestPage} from "@/ui/pages/TestPage"
import {JoinRoomPage} from "@/ui/pages/JoinRoomPage"
import {PerformancePage} from "@/ui/pages/PerformancePage"
import {SampleReadPage} from "@/ui/pages/SampleReadPage"
import {DevicePreviewPage} from "@/ui/pages/DevicePreviewPage"
import {PluginComparePage} from "@/ui/pages/PluginComparePage"
import {DemoModePage} from "@/ui/pages/DemoModePage"
import {TestingPage} from "@/ui/pages/TestingPage"
import {DemoModeRoute, DevicePreviewRoute, PluginCompareRoute} from "@/service/StudioNavigation"
import {SampleEditorPage} from "@/ui/pages/SampleEditorPage"
import {SampleEditorRoute} from "@/service/SampleEditorService"
import {ContestPage} from "@/ui/pages/contest/ContestPage"
import {TutorialPage} from "@/ui/pages/TutorialPage"
import {TutorialRoute} from "@/tutorial/TutorialRoute"

const StandaloneRoutes: ReadonlySet<string> = new Set([SampleEditorRoute])

export const App = (service: StudioService) => {
    const terminator = new Terminator()
    const favicon = document.querySelector<HTMLLinkElement>("link[rel='icon']")
    if (isDefined(favicon)) {
        terminator.own(service.roomAwareness.catchupAndSubscribe(owner =>
            favicon.href = isDefined(owner.getValue()) ? "/favicon-live.svg" : "/favicon.svg"))
    }
    const header: HTMLElement = <Header lifecycle={new Terminator()} service={service}/>
    const footer: HTMLElement = <Footer lifecycle={terminator} service={service}/>
    terminator.own(RouteLocation.get().catchupAndSubscribe(({path}) => {
        const standalone = StandaloneRoutes.has(path)
        header.classList.toggle("hidden", standalone || path === DemoModeRoute)
        footer.classList.toggle("hidden", standalone || path === DemoModeRoute)
    }))
    return (
        <Frag>
            <RoomStatus lifecycle={terminator} service={service}/>
            {header}
            <Router
                runtime={terminator}
                service={service}
                fallback={() => (
                    <div style={{flex: "1 0 0", display: "flex", justifyContent: "center", alignItems: "center"}}>
                        <span style={{fontSize: "50vmin"}}>404</span>
                    </div>
                )}
                routes={[
                    {path: "/", factory: WorkspacePage, reuse: true},
                    {path: "/create", factory: WorkspacePage, reuse: true},
                    {path: "/preferences", factory: PreferencesPage},
                    {path: "/storage", factory: StoragePage},
                    {path: "/storage/samples", factory: SampleFormatsPage},
                    {path: "/imprint", factory: ImprintPage},
                    {path: "/privacy", factory: PrivacyPage},
                    {path: "/manifesto", factory: ManifestoPage},
                    {path: "/changelog", factory: ChangelogPage},
                    {path: "/icons", factory: IconsPage},
                    {path: "/code", factory: CodeEditorPage},
                    {path: "/scripting", factory: CodeEditorPage},
                    {path: SampleEditorRoute, factory: SampleEditorPage},
                    {path: "/components", factory: ComponentsPage},
                    {path: "/automation", factory: AutomationPage},
                    {path: "/errors", factory: ErrorsPage},
                    {path: "/upload", factory: SampleUploadPage},
                    {path: "/colors", factory: ColorsPage},
                    {path: "/graph", factory: GraphPage},
                    {path: "/signal-graph", factory: SignalGraphPage},
                    {path: "/stats", factory: DashboardPage},
                    {
                        path: "/users", factory: (context) => {
                            history.replaceState(null, "", "/stats")
                            return DashboardPage(context)
                        }
                    },
                    {path: "/open-bundle/*", factory: OpenBundlePage},
                    {path: "/open-stage", factory: OpenBundlePage},
                    {path: "/open-project", factory: OpenProjectPage},
                    {path: "/open-template", factory: OpenTemplatePage},
                    {path: CommunityConnectRoute, factory: CommunityConnectPage},
                    {path: "/test", factory: TestPage},
                    {path: "/testing", factory: TestingPage},
                    {path: "/performance", factory: PerformancePage},
                    {path: "/performance/sample-read", factory: SampleReadPage},
                    {path: "/join/*", factory: JoinRoomPage},
                    {path: "/contests/*", factory: ContestPage},
                    {path: `${TutorialRoute.Path}/*`, factory: TutorialPage},
                    {path: DevicePreviewRoute, factory: DevicePreviewPage},
                    {path: PluginCompareRoute, factory: PluginComparePage},
                    {path: DemoModeRoute, factory: DemoModePage}
                ]}
            />
            <ChatOverlay lifecycle={terminator} service={service}/>
            {footer}
        </Frag>
    )
}