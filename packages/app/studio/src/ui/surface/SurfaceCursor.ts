import {CssUtils} from "@opendaw/lib-dom"
import {Surface} from "@/ui/surface/Surface.tsx"

export namespace SurfaceCursor {
    export const show = (cursor: CssUtils.Cursor | number): void =>
        Surface.forEach(surface => CssUtils.setCursor(cursor, surface.owner.document))
}
