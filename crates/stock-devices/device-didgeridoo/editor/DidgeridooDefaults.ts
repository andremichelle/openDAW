// the values of schema.json, without those a sound leaves alone: pitch, drone and volume
export const DidgeridooDefaults: Readonly<Record<string, number | boolean>> = {
    tongue: 0.35, open: 0.55, voice: 0, air: 0.25, rhythm: 1, speed: 1, depth: 0.5, swell: 0.4, decay: 0.4, breath: 0.35, breathTime: 12, reverb: 0.3
}
