// the values of schema.json, without those a sound leaves alone: pitch, drone and volume
export const HandpanDefaults: Readonly<Record<string, number | boolean>> = {
    kind: 0, scale: 0, touch: 0.35, ring: 0.5, shimmer: 0.35, body: 0.5, pace: 0.35, reverb: 0.35
}
