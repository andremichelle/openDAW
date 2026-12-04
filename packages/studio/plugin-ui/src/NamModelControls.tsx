import css from "./NamModelControls.sass?inline"
import {Exec, isDefined, Lifecycle, Optional, Procedure} from "@opendaw/lib-std"
import {createElement} from "@opendaw/lib-jsx"
import {Html} from "@opendaw/lib-dom"
import {Colors, IconSymbol} from "@opendaw/studio-enums"
import {Icon} from "@opendaw/studio-icons"
import {Button} from "./Button"
import {MenuButton} from "./MenuButton"

const className = Html.adoptStyleSheet(css, "NamModelControls")

// A Neural Amp Modeler model: browse TONE3000 or the hard drive, the pack's name, the model's
// menu, step arrows and the info button
export namespace NamModelControls {
    export type Actions = {
        readonly tone3000: Exec
        readonly local: Exec
        readonly menu: Procedure<HTMLButtonElement>
        readonly step: Procedure<-1 | 1>
        readonly info: Exec
    }

    export type View = {
        readonly element: HTMLElement
        // the source of TONE3000's logo
        readonly logo: Procedure<string>
        // the pack's title, none shows "N/A"
        readonly pack: Procedure<Optional<string>>
        // the model's label, `empty` shows it in italics
        readonly model: Procedure<{ readonly text: string, readonly empty: boolean }>
        readonly steps: Procedure<{ readonly previous: boolean, readonly next: boolean }>
        // a loaded model colours the row blue
        readonly loaded: Procedure<boolean>
    }

    export const create = (lifecycle: Lifecycle, {tone3000, local, menu, step, info}: Actions): View => {
        const logo: HTMLImageElement = <img alt="tone3000 logo"/>
        const packName: HTMLSpanElement = <span className="pack-name"/>
        const modelLabel: HTMLSpanElement = <span className="model-label"/>
        const previous: HTMLButtonElement = <button className="step-arrow" onclick={() => step(-1)}>&#9650;</button>
        const next: HTMLButtonElement = <button className="step-arrow" onclick={() => step(1)}>&#9660;</button>
        const modelRow: HTMLDivElement = (
            <div className="model-row">
                <MenuButton menu={menu}
                            appearance={{framed: true, color: Colors.shadow, activeColor: Colors.white}}
                            stretch={true}>{modelLabel}</MenuButton>
                <div className="step-arrows">{previous}{next}</div>
                <Button lifecycle={lifecycle}
                        onClick={info}
                        appearance={{framed: true, cursor: "pointer", color: Colors.shadow, activeColor: Colors.white}}>
                    <Icon symbol={IconSymbol.Info}/>
                </Button>
            </div>
        )
        const element: HTMLElement = (
            <div className={className}>
                <div className="browse-row">
                    <Button lifecycle={lifecycle}
                            onClick={tone3000}
                            appearance={{
                                framed: true, landscape: false, cursor: "pointer", color: Colors.shadow,
                                activeColor: Colors.white, tooltip: "Browse tone3000.com"
                            }}
                            className="tone3000-button">
                        {logo}
                    </Button>
                    <Button lifecycle={lifecycle}
                            onClick={local}
                            appearance={{
                                framed: true, cursor: "pointer", color: Colors.shadow,
                                activeColor: Colors.white, tooltip: "Browse local hard-drive"
                            }}>
                        <Icon symbol={IconSymbol.Browse}/>
                    </Button>
                    <div className="pack-label">
                        <span className="pack-header">Tone3000 Pack</span>
                        {packName}
                    </div>
                </div>
                {modelRow}
            </div>
        )
        return {
            element,
            logo: source => logo.src = source,
            pack: title => {
                packName.textContent = title ?? "N/A"
                packName.classList.toggle("empty", !isDefined(title))
            },
            model: ({text, empty}) => {
                modelLabel.textContent = text
                modelLabel.classList.toggle("empty", empty)
            },
            steps: ({previous: hasPrevious, next: hasNext}) => {
                previous.classList.toggle("disabled", !hasPrevious)
                next.classList.toggle("disabled", !hasNext)
            },
            loaded: loaded => modelRow.style.setProperty("--color", (loaded ? Colors.blue : Colors.shadow).toString())
        }
    }
}
