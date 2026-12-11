import { useEffect, useRef } from 'react'

// Browsers allow at most 64 KiB of keepalive request bodies in flight at
// once; stay a little under it.
const KEEPALIVE_LIMIT = 60000

// Fields the server can refuse on their own (a reserved URL, a bad date, a
// deleted category). Each goes in its own request, so a refusal can't take
// the rest of the edits down with it.
const REFUSABLE_FIELDS = ['slug', 'publish_date', 'category_id']

// Saves a draft's unsent fields when the tab is closed or reloaded, which
// unmount cleanup never sees.
//
// Usually they go out as keepalive PUTs, which the browser finishes sending
// after the page is gone. Those skip the save queue, so they're only used
// when no other save is still going (an older one landing after them would
// put older text back) and the bodies fit keepalive's limit. Otherwise the
// browser is asked to show its "Leave site?" prompt and a normal queued
// save starts at once: staying keeps the edits, and the save usually lands
// before the admin decides. The prompt also shows when nothing is waiting
// but a save is still on its way, since leaving could cut it off.
export default function useSaveOnUnload({ url, takeUnsent, saveDraft, savesInFlight }) {
  // The editor's functions change every render; the listener reads the
  // latest ones from here instead of being re-added each time.
  const latest = useRef(null)
  latest.current = { takeUnsent, saveDraft, savesInFlight }

  useEffect(() => {
    function handleBeforeUnload(e) {
      const { takeUnsent, saveDraft, savesInFlight } = latest.current
      const fields = takeUnsent()
      const hasFields = Object.keys(fields).length > 0
      const busy = savesInFlight.current > 0
      if (!hasFields && !busy) return

      if (hasFields && !busy) {
        const groups = REFUSABLE_FIELDS.filter(k => k in fields).map(k => ({ [k]: fields[k] }))
        const rest = Object.fromEntries(Object.entries(fields).filter(([k]) => !REFUSABLE_FIELDS.includes(k)))
        if (Object.keys(rest).length) groups.push(rest)
        const bodies = groups.map(g => JSON.stringify(g))
        const size = bodies.reduce((n, b) => n + new TextEncoder().encode(b).length, 0)
        if (size <= KEEPALIVE_LIMIT) {
          for (const body of bodies) {
            fetch(url, {
              method: 'PUT',
              headers: { 'Content-Type': 'application/json' },
              credentials: 'include',
              keepalive: true,
              body,
            }).catch(() => {})
          }
          return
        }
      }

      e.preventDefault()
      e.returnValue = ''
      // On a retryable failure saveDraft puts the fields back for the next
      // autosave or exit.
      if (hasFields) saveDraft(fields, { requeue: true }).catch(() => {})
    }

    window.addEventListener('beforeunload', handleBeforeUnload)
    return () => window.removeEventListener('beforeunload', handleBeforeUnload)
  }, [url])
}
