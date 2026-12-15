import css from "./OpenBundlePage.sass?inline"
import {createElement, PageContext, PageFactory} from "@opendaw/lib-jsx"
import {StudioService} from "@/service/StudioService.ts"
import {Html} from "@opendaw/lib-dom"
import {network, Promises} from "@opendaw/lib-runtime"
import {Errors, isNotNull, Option, Optional, RuntimeNotifier, tryCatch} from "@opendaw/lib-std"
import {ProjectBundle} from "@opendaw/studio-core"
import {CommunityLink} from "@/community/CommunityLink"

const className = Html.adoptStyleSheet(css, "OpenBundlePage")

const MaxBundleBytes = 1 << 30

const remixSource = (): Optional<string> => {
    const remixOf = new URLSearchParams(location.search).get("remixOf")
    return isNotNull(remixOf) && /^[A-Za-z0-9_-]{1,64}$/.test(remixOf) ? remixOf : undefined
}

const stageSource = async (): Promise<Option<string>> => {
    const result = tryCatch(() => new URL(new URLSearchParams(location.search).get("url") ?? ""))
    if (result.status === "failure") {return Option.None}
    const {protocol, hostname, host, origin} = result.value
    const local = hostname === "localhost" || hostname === "127.0.0.1"
    if (protocol !== "https:" && !(protocol === "http:" && local)) {return Option.None}
    if (CommunityLink.allowedOrigins(import.meta.env.DEV).includes(origin)) {return Option.wrap(result.value.toString())}
    const approved = await RuntimeNotifier.approve({
        headline: "Open Project",
        message: `This project comes from ${host}, not from openDAW. It may contain scripts that run in openDAW. Only open projects from sites you trust.`,
        approveText: "Open"
    })
    return approved ? Option.wrap(result.value.toString()) : Option.None
}

export const OpenBundlePage: PageFactory<StudioService> = ({service, path}: PageContext<StudioService>) => {
    const message: HTMLElement = <h5/>
    return (
        <div className={className} onInit={async (_element) => {
            const remixOf = path.startsWith("/open-stage") ? remixSource() : undefined
            const source = path.startsWith("/open-stage")
                ? await stageSource()
                : Option.wrap(`https://api.opendaw.studio/music/uploads/${path.substring(path.lastIndexOf("/") + 1)}/project.odb`)
            if (source.isEmpty()) {return}
            const dialog = RuntimeNotifier.progress({headline: "Loading bundle file..."})
            const {status, value: arrayBuffer, error} = await Promises.tryCatch(
                fetch(source.unwrap())
                    .then(response => Number(response.headers.get("Content-Length") ?? 0) > MaxBundleBytes
                        ? Promise.reject(new Error("The project is larger than 1 GB.")) : response)
                    .then(network.progress(progress => message.textContent = `Downloading Bundle... (${(progress * 100).toFixed(1)}%)`))
                    .then(x => x.arrayBuffer()))
            dialog.terminate()
            if (status === "rejected") {
                return RuntimeNotifier.info({headline: "Could not load bundle file", message: String(error)})
            } else {
                const {
                    status,
                    value: profile,
                    error
                } = await Promises.tryCatch(ProjectBundle.decode(service, arrayBuffer, undefined, remixOf))
                if (status === "rejected") {
                    if (Errors.isAbort(error)) {return}
                    return RuntimeNotifier.info({headline: "Could not decode bundle file", message: String(error)})
                }
                service.projectProfileService.setValue(Option.wrap(profile))
            }
        }}>{message}</div>
    )
}