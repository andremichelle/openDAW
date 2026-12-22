export namespace TutorialRoute {
    export const Path = "/tutorials"

    export const of = (uuid: string): string => `${Path}/${uuid}`
}
