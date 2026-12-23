// noinspection PlatformDetectionJS

import {isDefined, UUID} from "@opendaw/lib-std"

export namespace Browser {
    const hasLocation = typeof self !== "undefined" && "location" in self && typeof self.location !== undefined
    const hasNavigator = typeof self !== "undefined" && "navigator" in self && typeof self.navigator !== undefined
    export const isLocalHost = () => hasLocation && location.host.includes("localhost")
    export const isMacOS = () => hasNavigator && navigator.userAgent.includes("Mac OS X")
    export const isWindows = () => hasNavigator && navigator.userAgent.includes("Windows")
    export const isChrome = () => hasNavigator && /chrome|chromium|crios/.test(navigator.userAgent.toLowerCase()) && !/edg|opera|opr/.test(navigator.userAgent.toLowerCase())
    export const isFirefox = () => hasNavigator && navigator.userAgent.toLowerCase().includes("firefox")
    export const isMobile = (): boolean => {
        if (!hasNavigator) {return false}
        if ((navigator as any).userAgentData?.mobile === true) {return true}
        return /iPhone|iPod|Android.*Mobile|webOS|BlackBerry|Opera Mini|IEMobile/i.test(navigator.userAgent)
    }
    // the main pointer is a finger, true for an iPad even with a pen
    export const isCoarsePointer = () => typeof matchMedia !== "undefined" && matchMedia("(pointer: coarse)").matches
    export const isWeb = () => !isTauriApp()
    export const isVitest = typeof process !== "undefined" && process.env?.VITEST === "true"
    export const isTauriApp = () => "__TAURI__" in window
    export const userAgent = hasNavigator ? navigator.userAgent
        .replace(/^Mozilla\/[\d.]+\s*/, "")
        .replace(/\bAppleWebKit\/[\d.]+\s*/g, "")
        .replace(/\(KHTML, like Gecko\)\s*/g, "")
        .replace(/\bSafari\/[\d.]+\s*/g, "")
        .replace(/\s+/g, " ")
        .trim() : "N/A"
    // for user-initiated features only (e.g. cloud-backup lock), never for tracking or analytics.
    // "browser-id", not the legacy "__id__" key: that one carried the visitor-counting uuid and is purged at boot.
    export const id = () => {
        if (!hasLocation || typeof localStorage === "undefined") {return ""}
        const key = "browser-id"
        const id = localStorage.getItem(key)
        if (isDefined(id)) {return id}
        const newID = UUID.toString(UUID.generate())
        localStorage.setItem(key, newID)
        return newID
    }
}