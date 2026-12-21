import {UUID} from "@opendaw/lib-std"
import {SoundfontMetaData} from "./SoundfontMetaData"
import * as z from "zod"

export const Soundfont = SoundfontMetaData.extend({
    uuid: UUID.zType({string: z.string})
})

export type Soundfont = z.infer<typeof Soundfont>