import css from "./SoundfontControls.sass?inline"
import {isDefined, Optional, Procedure} from "@opendaw/lib-std"
import {createElement} from "@opendaw/lib-jsx"
import {Html} from "@opendaw/lib-dom"
import {IconSymbol} from "@opendaw/studio-enums"
import {Icon} from "@opendaw/studio-icons"
import {MenuButton} from "./MenuButton"
import {FlexSpacer} from "./FlexSpacer"

const className = Html.adoptStyleSheet(css, "SoundfontControls")

// The soundfont of a file pointer and the preset at an index: two menus, `soundfont` chooses or imports one,
// `preset` chooses among its presets
export namespace SoundfontControls {
    export type View = {
        readonly element: HTMLElement
        // the soundfont's name, or its loading state
        readonly soundfont: Procedure<string>
        // the preset's name and its number, none shows "No Preset"
        readonly preset: Procedure<Optional<{ readonly name: string, readonly index: number }>>
        // the soundfont's number of presets, none without a soundfont
        readonly count: Procedure<Optional<number>>
    }

    export const create = (menus: { readonly soundfont: Procedure<HTMLButtonElement>, readonly preset: Procedure<HTMLButtonElement> }): View => {
        const labelSoundfontName: HTMLElement = <span/>
        const labelPresetName: HTMLElement = <span data-index="1"/>
        const presetCount: HTMLElement = <h1>Preset</h1>
        const element: HTMLElement = (
            <div className={className}>
                <FlexSpacer pixels={2}/>
                <header>
                    <Icon symbol={IconSymbol.Book}/>
                    <h1>Soundfont</h1>
                </header>
                <div className="label">
                    <MenuButton menu={menus.soundfont}>{labelSoundfontName}</MenuButton>
                </div>
                <FlexSpacer pixels={4}/>
                <header>
                    <Icon symbol={IconSymbol.Piano}/>
                    {presetCount}
                </header>
                <div className="label">
                    <MenuButton menu={menus.preset}>{labelPresetName}</MenuButton>
                </div>
            </div>
        )
        return {
            element,
            soundfont: text => labelSoundfontName.textContent = text,
            preset: preset => {
                if (isDefined(preset)) {
                    labelPresetName.textContent = preset.name
                    labelPresetName.dataset["index"] = `#${preset.index + 1}`
                } else {
                    labelPresetName.textContent = "No Preset"
                    labelPresetName.dataset["index"] = ""
                }
            },
            count: count => presetCount.dataset["count"] = isDefined(count) ? `(${count})` : ""
        }
    }
}
