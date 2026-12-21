import {SampleMetaData} from "./SampleMetaData"

export namespace SampleOrigin {
    export const isOnline = (origin: SampleMetaData["origin"]): boolean => origin === "openDAW" || origin === "community"
}
