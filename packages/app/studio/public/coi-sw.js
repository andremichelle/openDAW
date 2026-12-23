// Adds the isolation headers SharedArrayBuffer needs, for a static host that cannot send them itself
self.addEventListener("install", () => self.skipWaiting())
self.addEventListener("activate", event => event.waitUntil(self.clients.claim()))
self.addEventListener("fetch", event => {
    const {request} = event
    if (new URL(request.url).origin !== self.location.origin) {return}
    if (request.cache === "only-if-cached" && request.mode !== "same-origin") {return}
    event.respondWith(isolate(request))
})

const isolate = async request => {
    const response = await fetch(request)
    if (response.status === 0) {return response}
    const headers = new Headers(response.headers)
    headers.set("Cross-Origin-Opener-Policy", "same-origin")
    headers.set("Cross-Origin-Embedder-Policy", "require-corp")
    headers.set("Cross-Origin-Resource-Policy", "same-origin")
    const body = [101, 204, 205, 304].includes(response.status) ? null : response.body
    return new Response(body, {status: response.status, statusText: response.statusText, headers})
}
