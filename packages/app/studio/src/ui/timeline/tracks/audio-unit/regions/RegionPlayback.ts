import {ppqn} from "@opendaw/lib-dsp"
import {Engine} from "@opendaw/studio-core"

export namespace RegionPlayback {
    export const playFrom = (engine: Pick<Engine, "setPosition" | "play">,
                             regions: ReadonlyArray<{ readonly position: ppqn }>): boolean => {
        if (regions.length === 0) {return false}
        engine.setPosition(regions.reduce((min, {position}) => Math.min(min, position), Number.POSITIVE_INFINITY))
        engine.play()
        return true
    }
}
