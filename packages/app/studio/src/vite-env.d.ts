/// <reference types="vite/client" />

declare module "*.sass?inline" {
    const css: string
    export default css
}

interface ImportMetaEnv {
    readonly BUILD_UUID: string
    readonly VITE_WCLAP_ORIGIN?: string
    readonly VITE_OPENSOUND_URL?: string
}

interface ImportMeta {
    readonly env: ImportMetaEnv
}