import * as z from "zod"

export const SampleMetaData = z.object({
    name: z.string(),
    bpm: z.number(),
    // the musical key: "G Major", "D Harmonic Minor", a bare root "F#" or a note sequence "A#-G"
    key: z.string().optional(),
    duration: z.number(),
    sample_rate: z.number(),
    origin: z.enum(["openDAW", "community", "recording", "import"]),
    custom: z.string().optional()
})

export type SampleMetaData = z.infer<typeof SampleMetaData>