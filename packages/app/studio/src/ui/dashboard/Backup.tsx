import {EmptyExec, Lifecycle} from "@opendaw/lib-std"
import {createElement} from "@opendaw/lib-jsx"
import {IconSymbol} from "@opendaw/studio-enums"
import {CloudBackup} from "@opendaw/studio-core"
import {Icon} from "@/ui/components/Icon"
import {StudioService} from "@/service/StudioService"
import {NextcloudDialogs} from "@/project/NextcloudDialogs"
import {RailSection} from "@/ui/dashboard/RailSection"
import {openManual} from "@/ui/manuals"
import {CommunityConnection} from "@/community/CommunityConnection"

type Construct = {
    lifecycle: Lifecycle
    service: StudioService
}

// The action itself is the entry; the trailing '?' opens the manual for that service.
const HelpLink = ({path, title}: { path: string, title: string }) => (
    <button className="help" title={title} onclick={() => openManual(path)}>
        <Icon symbol={IconSymbol.Help}/>
    </button>
)

export const Backup = ({lifecycle, service}: Construct) => (
    <RailSection title="Backup & Sync" vertical={true}>
        {/* over this studio's connection to the openDAW Community, while there is one */}
        <div className="entry" onInit={entry => lifecycle.own(CommunityConnection.current.catchupAndSubscribe(() =>
            entry.style.display = CommunityConnection.current.isEmpty() ? "none" : ""))}>
            <button className="link" title="Back up to your space on the openDAW Community"
                    onclick={() => CloudBackup.backup(service.cloudAuthManager, "Community").catch(EmptyExec)}>
                <Icon symbol={IconSymbol.OpenDAW}/><span>Community</span>
            </button>
        </div>
        <div className="entry">
            <button className="link" title="Back up to your own server"
                    onclick={() => CloudBackup.backup(service.cloudAuthManager, "CustomServer").catch(EmptyExec)}>
                <Icon symbol={IconSymbol.Server}/><span>Your Own Server</span>
            </button>
            <HelpLink path="/manuals/custom-server" title="Read about the backup to your own server"/>
        </div>
        <div className="entry">
            <button className="link" title="Back up to Dropbox"
                    onclick={() => CloudBackup.backup(service.cloudAuthManager, "Dropbox").catch(EmptyExec)}>
                <Icon symbol={IconSymbol.Dropbox}/><span>Dropbox</span>
            </button>
            <HelpLink path="/manuals/cloud-backup" title="Read about Dropbox backup"/>
        </div>
        <div className="entry">
            <button className="link" title="Back up to Google Drive"
                    onclick={() => CloudBackup.backup(service.cloudAuthManager, "GoogleDrive").catch(EmptyExec)}>
                <Icon symbol={IconSymbol.GoogleDrive}/><span>Google Drive</span>
            </button>
            <HelpLink path="/manuals/cloud-backup" title="Read about Google Drive backup"/>
        </div>
        <div className="entry">
            <button className="link" title="Browse Nextcloud projects"
                    onclick={() => NextcloudDialogs.browse(service)}>
                <Icon symbol={IconSymbol.Nextcloud}/><span>Nextcloud</span>
            </button>
            <HelpLink path="/manuals/nextcloud" title="Read about Nextcloud sync"/>
        </div>
    </RailSection>
)
