// A modified copy on another host must not count visitors or file its errors with the original project
export namespace OfficialSite {
    export const isHere = (): boolean =>
        location.hostname === "opendaw.studio" || location.hostname.endsWith(".opendaw.studio")

    export const ForkSource = "https://github.com/janikmucza-prog/janikmucza-prog.github.io/tree/ipad"
}
