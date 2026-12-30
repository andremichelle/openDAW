import {unitValue} from "@opendaw/lib-std"
import {RegionModifyStrategies} from "@opendaw/studio-core"
import {Modifier} from "@/ui/timeline/Modifier.ts"

export interface RegionModifier extends Modifier, RegionModifyStrategies {
    previewOpacity?(): unitValue
}
