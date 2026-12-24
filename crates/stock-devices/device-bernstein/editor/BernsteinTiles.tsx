import css from "./BernsteinTiles.sass?inline"
import {int, Procedure} from "@opendaw/lib-std"
import {createElement} from "@opendaw/lib-jsx"
import {Html} from "@opendaw/lib-dom"
import type {PluginEditorContext} from "@opendaw/studio-adapters"

const className = Html.adoptStyleSheet(css, "BernsteinTiles")

/** large tiles to choose from */
export namespace BernsteinTiles {
    export type Tile = readonly [name: string, hint?: string]

    export const create = (tiles: ReadonlyArray<Tile>, columns: 3 | 4, setup: (tile: HTMLElement, index: int) => void): { element: HTMLElement, select: Procedure<int> } => {
        const elements = tiles.map(([name, hint], index): HTMLElement => {
            const tile: HTMLElement = <div className="tile">{name}{hint === undefined ? false : <small>{hint}</small>}</div>
            setup(tile, index)
            return tile
        })
        return {
            element: <div className={Html.buildClassList(className, `columns-${columns}`)}>{elements}</div>,
            select: selected => elements.forEach((tile, index) => tile.classList.toggle("selected", index === selected))
        }
    }

    /** the kinds of a parameter, with its automation menu */
    export const ofParameter = ({lifecycle, parameters, ui}: PluginEditorContext, path: string, tiles: ReadonlyArray<Tile>, columns: 3 | 4): HTMLElement => {
        const parameter = parameters.number(path)
        const {element, select} = create(tiles, columns, (tile, index) => lifecycle.own(ui.choice(tile, parameter, index)))
        lifecycle.own(parameter.catchupAndSubscribe(owner => select(owner.getValue())))
        return ui.parameter(element, parameter, {change: false})
    }
}
