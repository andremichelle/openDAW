// Only a host without the isolation headers gets here, one reload hands the page to the service worker
if (!window.crossOriginIsolated && window.isSecureContext && "serviceWorker" in navigator) {
    const key = "coi-reloaded"
    navigator.serviceWorker.register("/coi-sw.js").then(() => navigator.serviceWorker.ready).then(() => {
        if (sessionStorage.getItem(key) !== null) {return}
        sessionStorage.setItem(key, "1")
        location.reload()
    })
}
