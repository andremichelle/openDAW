import {int, Procedure, unitValue, UUID} from "@opendaw/lib-std"
import type {StorageScan} from "@opendaw/studio-core/StorageScan"
import {SampleFormats} from "./SampleFormats"

export interface StorageInspectorProtocol {
    scan(catalogue: string, added: string, builds: ReadonlyArray<[string, UUID.String]>, walkProgress: Procedure<int>, scanProgress: Procedure<unitValue>): Promise<StorageScan.Report>
    scanSampleFormats(progress: Procedure<unitValue>): Promise<SampleFormats.Report>
}
