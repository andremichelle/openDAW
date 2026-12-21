import {Optional} from "@opendaw/lib-std"
import {Promises} from "@opendaw/lib-runtime"
import type {StudioService} from "@/service/StudioService"

// live rooms and yjs are a chunk of their own, loaded when the first room opens
export namespace LiveRooms {
    export const connect = (service: StudioService, roomName?: Optional<string>): Promise<void> =>
        Promises.guardedRetry(() => import("@/service/StudioLiveRoomConnect"), (_reason, count) => count < 10)
            .then(({connectRoom}) => connectRoom(service, roomName))
}
