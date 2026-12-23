import {createElement, RouteLocation} from "@opendaw/lib-jsx"
import {IconSymbol} from "@opendaw/studio-enums"
import {Icon} from "@/ui/components/Icon"
import {RailSection} from "@/ui/dashboard/RailSection"

const BUG = "https://github.com/andremichelle/openDAW/issues/new?template=bug_report.yml"
const FEATURE = "https://github.com/andremichelle/openDAW/issues/new?template=feature_request.yml"

export const HelpFeedback = () => (
    <RailSection title="Help & Feedback" vertical={true}>
        <button className="link" onclick={() => RouteLocation.get().navigateTo("/preferences")}>
            <Icon symbol={IconSymbol.System}/><span>Preferences</span>
        </button>
        <a className="link" href="/manuals/" target="manuals">
            <Icon symbol={IconSymbol.Book}/><span>Manuals</span>
        </a>
        <a className="link" href="/docs/scripting/" target="_blank" rel="noopener noreferrer">
            <Icon symbol={IconSymbol.Code}/><span>Scripting Docs</span>
        </a>
        <a className="link" href="https://opendaw.community/manuals/create-a-plugin" target="_blank" rel="noopener noreferrer">
            <Icon symbol={IconSymbol.Cube}/><span>Plugin Docs</span>
        </a>
        <a className="link" href={BUG} target="_blank" rel="noopener noreferrer">
            <Icon symbol={IconSymbol.Bug}/><span>Report a bug</span>
        </a>
        <a className="link" href={FEATURE} target="_blank" rel="noopener noreferrer">
            <Icon symbol={IconSymbol.Flask}/><span>Request a feature</span>
        </a>
        <button className="link" onclick={() => RouteLocation.get().navigateTo("/changelog")}>
            <Icon symbol={IconSymbol.NotePad}/><span>Changelog</span>
        </button>
    </RailSection>
)
