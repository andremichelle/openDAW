import {join} from "node:path"
import {SdkAssetFiles} from "./SdkAssetFiles.js"

export type OpenDAWNextOptions = { readonly base?: string }

type Header = { key: string, value: string }
type HeaderRule = { source: string, headers: Array<Header> }
// the members of a Next.js config this wrapper touches, so the SDK needs no next dependency
type NextConfig = { headers?: () => Promise<Array<HeaderRule>>, [key: string]: unknown }

// copies the SDK's runtime files into public/<base> (webpack and Turbopack serve public/) and isolates every page
export const withOpenDAW = <C extends NextConfig>(config: C, {base = "/opendaw"}: OpenDAWNextOptions = {}): C => {
    const folder = base.replace(/^\/|\/$/g, "")
    SdkAssetFiles.copy(process.cwd(), join(process.cwd(), "public", folder))
    const isolation: HeaderRule = {
        source: "/:path*",
        headers: Object.entries(SdkAssetFiles.IsolationHeaders).map(([key, value]) => ({key, value}))
    }
    return {...config, headers: async () => [...(config.headers === undefined ? [] : await config.headers()), isolation]}
}
