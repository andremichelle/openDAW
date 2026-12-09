import {Option} from "@opendaw/lib-std"
import {ProjectSkeleton} from "@opendaw/studio-adapters"
import {DawProjectService, ProjectProfile, SampleService} from "@opendaw/studio-core"
import {DawProjectClaps} from "@/service/DawProjectClaps"

// DAWproject import and export are a chunk of their own, loaded from their menu entries
export namespace DawProjects {
    export const importSkeleton = (sampleService: SampleService): Promise<Option<ProjectSkeleton>> =>
        DawProjectService.importDawproject(sampleService, {resolveClap: DawProjectClaps.resolve})

    export const exportProfile = (profile: ProjectProfile): Promise<void> => DawProjectService.exportDawproject(profile)
}
