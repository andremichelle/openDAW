import css from "./ManifestoPage.sass?inline"
import {Await, createElement, PageContext, PageFactory} from "@opendaw/lib-jsx"
import {StudioService} from "@/service/StudioService.ts"
import {Html} from "@opendaw/lib-dom"
import {installScrollbars} from "@/ui/components/Scrollbars"
import {BackButton} from "@/ui/pages/BackButton"
import {MarkdownLoader} from "@/ui/MarkdownLoader"

const className = Html.adoptStyleSheet(css, "ManifestoPage")

const loadManifesto = (): Promise<string> =>
    fetch(`${import.meta.env.BASE_URL}manifesto.md`, {cache: "no-store"}).then(response => {
        if (!response.ok) {return Promise.reject(response.statusText)}
        return response.text()
    })

export const ManifestoPage: PageFactory<StudioService> = ({lifecycle, service}: PageContext<StudioService>) => (
    <div className={className} onConnect={host => lifecycle.own(installScrollbars(host))}>
        <BackButton lifecycle={lifecycle} service={service}/>
        <div className="content">
            <Await factory={() => Promise.all([loadManifesto(), MarkdownLoader.load()])}
                   failure={({reason}) => `Could not load the manifesto (${reason})`}
                   loading={() => <p>Loading…</p>}
                   success={([text, {Markdown}]) => <Markdown text={text}/>}/>
        </div>
    </div>
)
