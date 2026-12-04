import {BoxGraph} from "@opendaw/lib-box"
import {clamp} from "@opendaw/lib-std"
import {BoxIO, TidalDeviceBox} from "@opendaw/studio-boxes"
import {TidalDeviceBoxAdapter} from "@opendaw/studio-adapters"

// a rate between two steps (written by a script) failed to open the editor, the engine plays it truncated
export const migrateTidalDeviceBox = (boxGraph: BoxGraph<BoxIO.TypeMap>, box: TidalDeviceBox): void => {
    const rate = box.rate.getValue()
    const step = Number.isFinite(rate) ? clamp(Math.trunc(rate), 0, TidalDeviceBoxAdapter.RateFractions.length - 1) : 0
    if (step === rate) {return}
    boxGraph.beginTransaction()
    box.rate.setValue(step)
    boxGraph.endTransaction()
}
