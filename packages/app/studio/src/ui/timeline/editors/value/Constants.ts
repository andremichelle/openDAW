import {StringMapping} from "@opendaw/lib-std"
import {Browser} from "@opendaw/lib-dom"

export const SlopeStringMapping = StringMapping.percent({bipolar: true, fractionDigits: 1})
export const EventRadius = 4
export const MidPointRadius = 2.5
export const RangePadding = 8
export const EventRatio = Browser.isCoarsePointer() ? 3.0 : 1.25 // 25% more hitarea, a finger needs more