// Shows notifications sent by the server (server/notify.js) and opens the right page when one is tapped.
self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()))

self.addEventListener('push', (e) => {
  let m = {}
  try { m = e.data.json() } catch { /* still has to show something */ }
  e.waitUntil(self.registration.showNotification(m.title ?? 'رفيق الحفظ', {
    body: m.body ?? '', tag: m.tag, renotify: !!m.tag, data: { url: m.url ?? '/home' }, icon: '/icon-192.png', badge: '/badge-96.png', lang: 'ar', dir: 'rtl',
  }))
})

self.addEventListener('notificationclick', (e) => {
  e.notification.close()
  const { url } = e.notification.data
  e.waitUntil((async () => {
    const [open] = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    if (!open) return self.clients.openWindow(url)
    open.postMessage({ go: url })
    return open.focus()
  })())
})
