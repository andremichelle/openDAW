import * as z from "zod"
import {ColorSchemes, DefaultColorScheme, MaxTrackHeight} from "@opendaw/studio-enums"
import {ColorCodes, TrackType} from "@opendaw/studio-adapters"

export const FpsOptions = [24, 25, 29.97, 30] as const
export const OverlappingRegionsBehaviourOptions = ["clip", "push-existing", "keep-existing"] as const
export const WclapZoomOptions = [50, 75, 100, 125] as const
export const RegionStyleOptions = ["classic", "modern"] as const
export const SnapBypassKeyOptions = ["shift", "control"] as const

const regionHue = (type: TrackType) => z.number().int().min(0).max(360).catch(ColorCodes.forTrackType(type))

const nearestWclapZoom = (input: unknown): typeof WclapZoomOptions[number] => typeof input === "number"
    ? WclapZoomOptions.reduce((best, value) => Math.abs(value - input) < Math.abs(best - input) ? value : best)
    : 75

export const StudioSettingsSchema = z.object({
    "visibility": z.object({
        "visible-help-hints": z.boolean(),
        "enable-history-buttons": z.boolean(),
        "base-frequency": z.boolean(),
        "toasts": z.boolean(),
        "show-output-track": z.boolean(),
        "offer-studio-tour": z.boolean()
    }).default({
        "visible-help-hints": true,
        "enable-history-buttons": navigator.maxTouchPoints > 0,
        "base-frequency": false,
        "toasts": true,
        "show-output-track": false,
        "offer-studio-tour": true
    }),
    "timeline": z.object({
        "default-track-height": z.number().int().min(0).max(MaxTrackHeight).catch(0),
        "markers": z.boolean(),
        "tempo": z.boolean(),
        "signature": z.boolean(),
        "key": z.boolean().catch(false),
        "chords": z.boolean().catch(false),
        "clips": z.boolean(),
        "follow-cursor": z.boolean(),
        "region-style": z.enum(RegionStyleOptions).catch("classic")
    }).default({
        "default-track-height": 0,
        "markers": true,
        "tempo": false,
        "signature": false,
        "key": false,
        "chords": false,
        "clips": true,
        "follow-cursor": false,
        "region-style": "classic"
    }),
    "region-colors": z.object({
        "audio": regionHue(TrackType.Audio),
        "notes": regionHue(TrackType.Notes),
        "automation": regionHue(TrackType.Value)
    }).default({
        "audio": ColorCodes.forTrackType(TrackType.Audio),
        "notes": ColorCodes.forTrackType(TrackType.Notes),
        "automation": ColorCodes.forTrackType(TrackType.Value)
    }),
    "appearance": z.object({
        "color-scheme": z.enum(ColorSchemes).catch(DefaultColorScheme),
        "clamp-to-60fps": z.boolean().catch(true)
    }).default({
        "color-scheme": DefaultColorScheme,
        "clamp-to-60fps": true
    }),
    "time-display": z.object({
        "musical": z.boolean(),
        "absolute": z.boolean(),
        "details": z.boolean(),
        "count-bars-from-zero": z.boolean(),
        "fps": z.union(FpsOptions.map(value => z.literal(value)))
    }).default({musical: true, absolute: false, details: false, "count-bars-from-zero": false, fps: 25}),
    "engine": z.object({
        "note-audition-while-editing": z.boolean(),
        "auto-create-output-maximizer": z.boolean(),
        "stop-playback-when-overloading": z.boolean(),
        "latency-warning-threshold": z.number().catch(25)
    }).default({
        "note-audition-while-editing": true,
        "auto-create-output-maximizer": true,
        "stop-playback-when-overloading": true,
        "latency-warning-threshold": 25
    }),
    "pointer": z.object({
        "dragging-use-pointer-lock": z.boolean(),
        "modifying-controls-wheel": z.boolean(),
        "wheel-zoom-speed": z.number().catch(100),
        "wheel-scroll-speed": z.number().catch(100)
    }).default({
        "dragging-use-pointer-lock": false,
        "modifying-controls-wheel": false,
        "wheel-zoom-speed": 100,
        "wheel-scroll-speed": 100
    }),
    "editing": z.object({
        "overlapping-regions-behaviour": z.enum(OverlappingRegionsBehaviourOptions),
        "show-clipboard-menu": z.boolean(),
        "snap-bypass-key": z.enum(SnapBypassKeyOptions).catch("shift")
    }).default({
        "overlapping-regions-behaviour": "clip",
        "show-clipboard-menu": false,
        "snap-bypass-key": "shift"
    }),
    "webclap": z.object({
        "default-zoom": z.union(WclapZoomOptions.map(value => z.literal(value))).catch(({input}) => nearestWclapZoom(input))
    }).default({
        "default-zoom": 75
    }),
    "device-browser": z.object({
        "auto-load-limit": z.number().int().min(0).catch(10)
    }).default({
        "auto-load-limit": 10
    }),
    "debug": z.object({
        "footer-show-fps-meter": z.boolean(),
        "footer-show-samples-memory": z.boolean(),
        "footer-show-build-infos": z.boolean(),
        "show-cpu-stats": z.boolean(),
        "enable-beta-features": z.boolean(),
        "enable-debug-menu": z.boolean(),
        "plugin-editors-in-frames": z.boolean().default(false)
    }).default({
        "footer-show-fps-meter": false,
        "footer-show-samples-memory": false,
        "footer-show-build-infos": false,
        "show-cpu-stats": false,
        "enable-beta-features": false,
        "enable-debug-menu": false,
        "plugin-editors-in-frames": false
    })
})

export type StudioSettings = z.infer<typeof StudioSettingsSchema>