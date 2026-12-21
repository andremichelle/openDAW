import {UUID} from "@opendaw/lib-std"
import {SampleMetaData} from "./SampleMetaData"
import * as z from "zod"

export const Sample = SampleMetaData.extend({
    uuid: UUID.zType({string: z.string})
})

export type Sample = z.infer<typeof Sample>