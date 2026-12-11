import { useState, useEffect, useCallback, useRef, useMemo } from 'react'
import { useParams, useNavigate, Link } from 'react-router'
import { ArrowLeft, ChevronRight, ExternalLink, PanelRight, Pencil, Plus, Trash2, Upload, X, Type, BookA, BookType } from 'lucide-react'
import RichTextEditor from '../../components/admin/editor'
import { handleUploadFull } from '../../components/admin/editor/upload'
import { Field, Textarea, Toggle } from '../../components/admin/AdminPage'
import SlugUrlField from '../../components/admin/SlugUrlField'
import { Tooltip } from '../../components/ui/Tooltip'
import Popover from '../../components/ui/Popover'
import FilterCombobox from '../../components/ui/FilterCombobox'
import DatePicker from '../../components/ui/DatePicker'
import AvatarCropperModal from '../../components/AvatarCropperModal'
import { getInitials } from '../../utils/getInitials'
import { useToast } from '../../context/ToastContext'
import { useSiteConfig } from '../../hooks/useSiteConfig'
import { useAdminAuth } from '../../context/AdminAuthContext'
import useSaveOnUnload from '../../hooks/useSaveOnUnload'
import { extractExcerpt } from '../../utils/extractExcerpt'

const AUTOSAVE_DELAY = 2000

// A 4xx save failure, other than a lapsed session or rate limit, means the
// server refused a value for good (a reserved URL, a deleted category):
// sending it again can't succeed, so it isn't retried.
function isRefusal(err) {
  return err.status >= 400 && err.status < 500 && ![401, 408, 429].includes(err.status)
}

const fontFamilyButtonGroup = 'flex self-start gap-0.5 bg-gray-100 rounded-lg p-0.5'
const fontFamilyButton = (active) => `p-1.5 rounded-md transition-colors ${active ? 'bg-white text-gray-800 shadow-sm' : 'text-gray-500 hover:text-gray-700'}`

const MONTHS = ['January','February','March','April','May','June','July','August','September','October','November','December']
const MONTHS_SHORT = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec']

function ordinal(day) {
  if ([1, 21, 31].includes(day)) return 'st'
  if ([2, 22].includes(day)) return 'nd'
  if ([3, 23].includes(day)) return 'rd'
  return 'th'
}

function formatPublishDateTime(isoStr) {
  if (!isoStr) return ''
  const d = new Date(isoStr)
  const month = MONTHS[d.getMonth()]
  const day = d.getDate()
  const year = d.getFullYear()
  const time = d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true })
  return `${month} ${day}, ${year} at ${time}`
}

function formatPublishShort(isoStr) {
  if (!isoStr) return ''
  const d = new Date(isoStr)
  const month = MONTHS[d.getMonth()]
  const day = d.getDate()
  return `${month} ${day}${ordinal(day)}`
}

function formatDateTimeLong(isoStr) {
  if (!isoStr) return ''
  const d = new Date(isoStr)
  const month = MONTHS_SHORT[d.getMonth()]
  const day = d.getDate()
  const year = d.getFullYear()
  const time = d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true })
  return `${month} ${day}, ${year} at ${time}`
}

function formatScheduledHover(isoStr) {
  if (!isoStr) return ''
  const d = new Date(isoStr)
  const time = d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true })
  const tz = Intl.DateTimeFormat('en-US', { timeZoneName: 'short' })
    .formatToParts(d).find(p => p.type === 'timeZoneName')?.value ?? 'UTC'
  const month = MONTHS_SHORT[d.getMonth()]
  const day = d.getDate()
  const year = d.getFullYear()
  return `to be published at ${time} (${tz}) on ${month} ${day}, ${year}`
}

function countWords(html) {
  const text = new DOMParser().parseFromString(html, 'text/html').body.textContent || ''
  const words = text.trim().split(/\s+/).filter(Boolean)
  return words.length
}

function slugify(text) {
  return text
    .toLowerCase()
    .trim()
    .replace(/[^\w\s-]/g, '')
    .replace(/[\s_]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

// Builds a "YYYY-MM-DDTHH:MM" string from the browser's local wall-clock
// time - matching the convention used everywhere else in this file for
// publish_date (naive strings interpreted as local time on both write and
// read). new Date().toISOString() must NOT be used here: it returns UTC,
// and slicing off the "Z" leaves a UTC reading that gets silently
// re-interpreted as local time when displayed, shifting "publish now" by
// the local UTC offset.
function localNowString() {
  const d = new Date()
  const pad = n => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

function tzAbbr() {
  return (
    Intl.DateTimeFormat('en-US', { timeZoneName: 'short' })
      .formatToParts(new Date())
      .find(p => p.type === 'timeZoneName')?.value ?? 'UTC'
  )
}

const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/

function PublishDateField({ datePart, timePart, onDateChange, onTimeChange, onBlur }) {
  const tz = useMemo(tzAbbr, [])
  const [timeError, setTimeError] = useState(false)

  return (
    <div className="flex flex-col gap-1.5">
      <label className="text-sm font-medium text-gray-700">Publish date</label>
      <div className="flex gap-2">
        <DatePicker value={datePart} onChange={onDateChange} onBlur={onBlur} className="flex-1" />

        <div className="relative flex-1">
          <input
            type="text"
            value={timePart}
            onChange={e => {
              onTimeChange(e.target.value)
              if (timeError && TIME_RE.test(e.target.value)) setTimeError(false)
            }}
            onBlur={() => {
              if (timePart && !TIME_RE.test(timePart)) {
                setTimeError(true)
              } else {
                setTimeError(false)
                onBlur()
              }
            }}
            placeholder="00:00"
            className={`rounded-md border px-3 py-2 text-sm text-gray-900 w-full outline-none ${timeError ? 'border-red-400 focus:border-red-400' : 'border-gray-300 focus:border-gray-400'}`}
            style={{ paddingRight: `${tz.length * 7 + 12}px` }}
          />
          <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-xs text-gray-400 pointer-events-none select-none">
            {tz}
          </span>
        </div>
      </div>
      {timeError && (
        <p className="text-xs text-red-500 -mt-1">Must be in format: &ldquo;15:00&rdquo;</p>
      )}
    </div>
  )
}

// ── Publish Dialog ────────────────────────────────────────────────────────────

function PublishDialog({ publishChoice, onChoiceChange, datePart, timePart, onDateChange, onTimeChange, onDateBlur, onClose, onContinue }) {
  const canContinue = publishChoice === 'now' || (publishChoice === 'later' && datePart)

  return (
    <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50">
      <div className="bg-white rounded-xl shadow-lg w-full max-w-md p-6 flex flex-col gap-5">
        <div className="flex items-center justify-between">
          <h3 className="font-semibold text-gray-900">Publish</h3>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600"><X size={16} /></button>
        </div>

        <div className="flex flex-col gap-3">
          {/* Publish right now */}
          <button
            onClick={() => onChoiceChange('now')}
            className={`flex items-center gap-3 rounded-lg border px-4 py-3 text-left transition-colors ${
              publishChoice === 'now' ? 'border-gray-900 bg-gray-50' : 'border-gray-200 hover:bg-gray-50'
            }`}
          >
            <div className={`w-4 h-4 rounded-full border-2 shrink-0 flex items-center justify-center ${publishChoice === 'now' ? 'border-gray-900' : 'border-gray-300'}`}>
              {publishChoice === 'now' && <div className="w-2 h-2 rounded-full bg-gray-900" />}
            </div>
            <span className="text-sm font-medium text-gray-800">Publish Right Now</span>
          </button>

          {/* Schedule for later */}
          <div>
            <button
              onClick={() => onChoiceChange('later')}
              className={`w-full flex items-center gap-3 rounded-lg border px-4 py-3 text-left transition-colors ${
                publishChoice === 'later' ? 'border-gray-900 bg-gray-50' : 'border-gray-200 hover:bg-gray-50'
              }`}
            >
              <div className={`w-4 h-4 rounded-full border-2 shrink-0 flex items-center justify-center ${publishChoice === 'later' ? 'border-gray-900' : 'border-gray-300'}`}>
                {publishChoice === 'later' && <div className="w-2 h-2 rounded-full bg-gray-900" />}
              </div>
              <span className="text-sm font-medium text-gray-800">Schedule for later</span>
            </button>
            {publishChoice === 'later' && (
              <div className="mt-3 px-1">
                <PublishDateField
                  datePart={datePart}
                  timePart={timePart}
                  onDateChange={onDateChange}
                  onTimeChange={onTimeChange}
                  onBlur={onDateBlur}
                />
              </div>
            )}
          </div>
        </div>

        <div className="flex justify-end">
          <button
            onClick={onContinue}
            disabled={!canContinue}
            className="inline-flex items-center gap-1.5 rounded-md bg-gray-900 px-4 py-2 text-sm font-medium text-white hover:bg-gray-700 disabled:opacity-40 transition-colors"
          >
            Continue <ChevronRight size={15} />
          </button>
        </div>
      </div>
    </div>
  )
}

// ── Final Review Dialog ───────────────────────────────────────────────────────

function FinalReviewDialog({ publishChoice, publishDate, onBack, onClose, onConfirm, saving }) {
  const isNow = publishChoice === 'now'
  const bodyMessage = isNow
    ? 'Your post will be published on your site.'
    : `On ${formatPublishDateTime(publishDate)} your post will be published on your site.`
  const buttonLabel = isNow
    ? 'Publish post, right now'
    : `Publish post, on ${formatPublishShort(publishDate)}`

  return (
    <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50">
      <div className="bg-white rounded-xl shadow-lg w-full max-w-md p-6 flex flex-col gap-5">
        <div className="flex items-center justify-between">
          <h3 className="font-semibold text-gray-900">Final Review</h3>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600"><X size={16} /></button>
        </div>

        <p className="text-sm text-gray-700">{bodyMessage}</p>

        <div className="flex items-center gap-3">
          <button
            onClick={onConfirm}
            disabled={saving}
            className="rounded-md bg-green-600 px-4 py-2 text-sm font-medium text-white hover:bg-green-700 disabled:opacity-50 transition-colors"
          >
            {saving ? 'Publishing…' : buttonLabel}
          </button>
          <button
            onClick={onBack}
            className="rounded-md border border-gray-200 px-4 py-2 text-sm text-gray-500 hover:bg-gray-50 transition-colors"
          >
            Back to settings
          </button>
        </div>
      </div>
    </div>
  )
}

// ── Unpublish / Unschedule Dialog ─────────────────────────────────────────────

function RevertDialog({ type, publishDate, onClose, onConfirm, saving }) {
  const isPublished = type === 'published'
  const title = isPublished ? 'Unpublish' : 'Unschedule'
  const largeText = isPublished ? 'This post has been published' : 'This post has been scheduled'
  const smallText = isPublished
    ? `Your post was published on your site on ${formatDateTimeLong(publishDate)}.`
    : `Your post will be published on your site on ${formatDateTimeLong(publishDate)}.`
  const btnLabel = isPublished
    ? 'Unpublish and revert to a private draft'
    : 'Unschedule and revert to a private draft'

  return (
    <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50">
      <div className="bg-white rounded-xl shadow-lg w-full max-w-sm p-6 flex flex-col gap-4">
        <div className="flex items-center justify-between">
          <h3 className="font-semibold text-gray-900">{title}</h3>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600"><X size={16} /></button>
        </div>

        <div className="flex flex-col gap-2">
          <p className="text-base font-medium text-gray-800">{largeText}</p>
          <p className="text-sm text-gray-500">{smallText}</p>
        </div>

        <button
          onClick={onConfirm}
          disabled={saving}
          className="self-start rounded-md border border-gray-200 px-4 py-2 text-sm font-medium text-green-600 hover:bg-gray-50 disabled:opacity-50 transition-colors"
        >
          {saving ? 'Reverting…' : btnLabel}
        </button>
      </div>
    </div>
  )
}

// ── Delete Confirmation Dialog ────────────────────────────────────────────────

function DeleteDialog({ onClose, onConfirm, deleting }) {
  return (
    <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50">
      <div className="bg-white rounded-xl shadow-lg w-full max-w-sm p-6 flex flex-col gap-4">
        <h3 className="font-semibold text-gray-900">Delete post?</h3>
        <p className="text-sm text-gray-500">This will permanently delete the post and all its comments.</p>
        <div className="flex gap-3 justify-end">
          <button onClick={onClose} className="text-sm text-gray-500 hover:text-gray-700 px-3 py-1.5">Cancel</button>
          <button
            onClick={onConfirm}
            disabled={deleting}
            className="rounded-md bg-red-600 px-4 py-2 text-sm font-medium text-white hover:bg-red-700 disabled:opacity-50"
          >
            {deleting ? 'Deleting…' : 'Delete'}
          </button>
        </div>
      </div>
    </div>
  )
}

// ── Main Editor ───────────────────────────────────────────────────────────────

export default function AdminBlogEditorPage() {
  const { id } = useParams()
  const navigate = useNavigate()
  const { addToast } = useToast()
  const { config: siteConfig } = useSiteConfig()
  const { admin } = useAdminAuth()
  const [owner, setOwner] = useState(null)

  useEffect(() => {
    fetch('/api/admin/accounts/owner', { credentials: 'include' })
      .then(r => r.ok ? r.json() : null)
      .then(setOwner)
      .catch(() => {})
  }, [])

  const [categories, setCategories] = useState([])

  useEffect(() => {
    fetch('/api/admin/blog/categories', { credentials: 'include' })
      .then(r => r.ok ? r.json() : [])
      .then(setCategories)
      .catch(() => {})
  }, [])

  const [post, setPost] = useState(null)
  const [loading, setLoading] = useState(true)
  const [status, setStatus] = useState('draft')

  // Draft save status indicator
  const [draftStatus, setDraftStatus] = useState('new') // new | draft | saving | draft-saved

  // Published/scheduled dirty tracking
  const [isDirty, setIsDirty] = useState(false)
  const [updateSaving, setUpdateSaving] = useState(false)

  // Dialog states
  const [publishDialog, setPublishDialog] = useState(null) // null | 'options' | 'review'
  const [publishChoice, setPublishChoice] = useState('now')
  const [publishSaving, setPublishSaving] = useState(false)
  const [revertDialog, setRevertDialog] = useState(false)
  const [revertSaving, setRevertSaving] = useState(false)
  const [deleteDialog, setDeleteDialog] = useState(false)
  const [deleting, setDeleting] = useState(false)

  // Scheduled header hover
  const [scheduledHover, setScheduledHover] = useState(false)

  // Settings panel visibility - closed by default below the `lg` breakpoint
  // where it renders as an overlay, so opening the editor doesn't immediately
  // cover the content on mobile.
  const [panelOpen, setPanelOpen] = useState(() => (
    typeof window === 'undefined' || window.matchMedia('(min-width: 1024px)').matches
  ))

  // Form fields
  const [title, setTitle] = useState('')
  const [contentHtml, setContentHtml] = useState('')
  const [slug, setSlug] = useState('')
  const [excerpt, setExcerpt] = useState('')
  const [metaDescription, setMetaDescription] = useState('')
  const [scrollableNavEnabled, setScrollableNavEnabled] = useState(false)
  const [fontFamily, setFontFamily] = useState('default')
  // These are used by the sidebar AND the publish dialog
  const [publishDatePart, setPublishDatePart] = useState('')
  const [publishTimePart, setPublishTimePart] = useState('')
  // Dialog-local publish date (reset when dialog opens)
  const [dialogDatePart, setDialogDatePart] = useState('')
  const [dialogTimePart, setDialogTimePart] = useState('')
  const [thumbnailFilename, setThumbnailFilename] = useState('')
  const [thumbnailCaption, setThumbnailCaption] = useState('')
  const [thumbnailWidth, setThumbnailWidth] = useState(null)
  const [thumbnailHeight, setThumbnailHeight] = useState(null)
  const [listThumbnailFilename, setListThumbnailFilename] = useState('')
  const [listThumbnailAuto, setListThumbnailAuto] = useState(true)
  const [listThumbnailCropSrc, setListThumbnailCropSrc] = useState(null)
  const [categoryId, setCategoryId] = useState(null)

  const autosaveTimer = useRef(null)
  const pendingFields = useRef({})
  // Chains save() calls so their requests always reach the server in the
  // order they were made - without this, a slow earlier request (e.g. a
  // background autosave) can resolve after a faster later one (e.g. a
  // sidebar save or Publish) and silently overwrite it with stale data.
  const saveQueue = useRef(Promise.resolve())
  // Saves called but not yet settled. useSaveOnUnload won't send a
  // tab-close save around the queue while one of these is still going.
  const savesInFlight = useRef(0)
  // Draft saves (saveDraft) not yet settled, so the back link can wait for
  // them, including any fields a failed one puts back.
  const draftSaves = useRef(new Set())
  // Sidebar text typed since its last save. It's sent when the field loses
  // focus, or on the way out if the editor is left while it's still focused.
  const unsavedSidebar = useRef(null)
  const leaving = useRef(false)
  const slugEdited = useRef(false)
  const excerptEdited = useRef(false)
  // Suppresses repeat toasts for the same ongoing failure - scheduleSave
  // retries every AUTOSAVE_DELAY regardless of whether the last attempt
  // failed, so without this a persistent failure (e.g. the post got
  // published elsewhere mid-edit, now permanently 403ing) would pop a new
  // toast every ~2s for as long as the admin keeps typing. Reset to false
  // the moment any save succeeds again.
  const saveErrorShown = useRef(false)
  const editorRef = useRef(null)
  const featureImageInputRef = useRef(null)
  const listThumbnailInputRef = useRef(null)
  const scrollContainerRef = useRef(null)
  const titleRef = useRef(null)

  useEffect(() => {
    const el = titleRef.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${el.scrollHeight}px`
  }, [title])

  useEffect(() => {
    fetch(`/api/admin/blog/posts/${id}`, { credentials: 'include' })
      .then(r => r.json())
      .then(data => {
        setPost(data)
        const isNew = (data.title === 'Untitled' || !data.title) && !data.content_html
        setTitle(isNew ? '' : data.title || '')
        setSlug(data.slug || '')
        slugEdited.current = !/^untitled(-\d+)?$/.test(data.slug || '')
        setExcerpt(data.excerpt || '')
        excerptEdited.current = !!(data.excerpt && data.excerpt !== extractExcerpt(data.content_html || ''))
        setMetaDescription(data.meta_description || '')
        setScrollableNavEnabled(!!data.scrollable_nav_enabled)
        setFontFamily(data.font_family || 'default')
        const dtStr = data.publish_date ? data.publish_date.slice(0, 16) : ''
        setPublishDatePart(dtStr ? dtStr.slice(0, 10) : '')
        setPublishTimePart(dtStr ? dtStr.slice(11, 16) : '')
        setThumbnailFilename(data.thumbnail_filename || '')
        setThumbnailCaption(data.thumbnail_caption || '')
        setThumbnailWidth(data.thumbnail_width || null)
        setThumbnailHeight(data.thumbnail_height || null)
        setListThumbnailFilename(data.list_thumbnail_filename || '')
        setListThumbnailAuto(data.list_thumbnail_auto ?? true)
        setCategoryId(data.category_id || null)
        const s = data.status || 'draft'
        setStatus(s)
        setContentHtml(data.content_html || '')
        setDraftStatus(s === 'draft' ? (isNew ? 'new' : 'draft') : 'idle')
        setLoading(false)
        // Contributors can't save changes to a post once it's published or
        // scheduled (see update_post), and it's already live/queued on the
        // public site regardless - sitting in the editor at that point is
        // just a dead end, so redirect away entirely rather than showing a
        // read-only view nobody asked for.
        if (admin?.role === 'contributor' && (data.author_id !== admin.id || (data.status || 'draft') !== 'draft')) {
          navigate('/admin/blog/posts', { replace: true })
        }
      })
  }, [id])

  function combineDate(dp = publishDatePart, tp = publishTimePart) {
    if (!dp) return null
    return tp ? `${dp}T${tp}` : dp
  }

  function combineDateFromDialog(dp = dialogDatePart, tp = dialogTimePart) {
    if (!dp) return null
    return tp ? `${dp}T${tp}` : dp
  }

  // ── Save helper ──────────────────────────────────────────────────────────────

  const save = useCallback((fields) => {
    const run = async () => {
      const res = await fetch(`/api/admin/blog/posts/${id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify(fields),
      })
      const data = await res.json()
      if (!res.ok) throw Object.assign(new Error(data.error || 'Save failed'), { status: res.status })
      saveErrorShown.current = false
      // slug_collided means the backend silently suffixed a taken slug rather
      // than rejecting the save - only worth a toast once the admin has taken
      // manual ownership of the slug (typed into the URL field, or reached
      // publish/update, where slugEdited is forced true); a still-automatic,
      // title-derived slug should keep resolving silently.
      if (data.slug_collided && slugEdited.current) {
        addToast({ message: 'That URL is already taken', subtext: `Saved as "${data.slug}" instead.` })
      }
      setPost(data)
      setSlug(data.slug)
      setExcerpt(data.excerpt || '')
      setListThumbnailFilename(data.list_thumbnail_filename || '')
      setListThumbnailAuto(data.list_thumbnail_auto ?? true)
      const savedDt = data.publish_date ? data.publish_date.slice(0, 16) : ''
      setPublishDatePart(savedDt ? savedDt.slice(0, 10) : '')
      setPublishTimePart(savedDt ? savedDt.slice(11, 16) : '')
      return data
    }
    // Don't start this request until whatever was queued before it has
    // settled, so a slow request can never resolve after (and stomp) one
    // that was made later.
    savesInFlight.current += 1
    const result = saveQueue.current.then(run, run)
      .finally(() => { savesInFlight.current -= 1 })
    saveQueue.current = result.then(() => {}, () => {})
    return result
  }, [id])

  // Saves draft fields so one bad value can't block the rest. If the server
  // refuses the batch, each field is sent alone and only the refused ones
  // are dropped (the error still reports them). With requeue, fields that
  // failed for any other reason (offline, server error) go back on the
  // waiting list, under anything typed since, for the next save to retry.
  const saveDraft = useCallback((fields, { requeue = false } = {}) => {
    const putBack = f => { if (requeue) pendingFields.current = { ...f, ...pendingFields.current } }
    const run = async () => {
      try {
        return await save(fields)
      } catch (err) {
        const keys = Object.keys(fields)
        if (!isRefusal(err) || keys.length < 2) {
          if (!isRefusal(err)) putBack(fields)
          throw err
        }
        let firstErr = null
        for (const key of keys) {
          try {
            await save({ [key]: fields[key] })
          } catch (e) {
            if (!isRefusal(e)) putBack({ [key]: fields[key] })
            firstErr ??= e
          }
        }
        if (firstErr) throw firstErr
      }
    }
    const promise = run()
    draftSaves.current.add(promise)
    const forget = () => draftSaves.current.delete(promise)
    promise.then(forget, forget)
    return promise
  }, [save])

  // ── Auto-save (draft only) ───────────────────────────────────────────────────

  // Cancels any scheduled autosave and hands back whatever fields it hadn't
  // sent yet, so an explicit save (sidebar blur, publish) can carry them
  // along instead of the debounce timer discarding them by getting
  // cancelled out from under it.
  function flushPending() {
    clearTimeout(autosaveTimer.current)
    const pending = pendingFields.current
    pendingFields.current = {}
    return pending
  }

  // Everything not yet sent: the autosave waiting list plus sidebar text
  // typed without leaving the field. Only refs, so it's safe to call from
  // cleanup and unload handlers.
  function takeUnsent() {
    const fields = { ...flushPending(), ...unsavedSidebar.current }
    unsavedSidebar.current = null
    return fields
  }

  // Leaving the editor by any route (sidebar link, browser back) sends
  // whatever hadn't been sent yet instead of dropping it.
  useEffect(() => () => {
    clearTimeout(autosaveTimer.current)
    const fields = { ...pendingFields.current, ...unsavedSidebar.current }
    pendingFields.current = {}
    unsavedSidebar.current = null
    if (Object.keys(fields).length) saveDraft(fields).catch(() => {})
  }, [saveDraft])

  useSaveOnUnload({ url: `/api/admin/blog/posts/${id}`, takeUnsent, saveDraft, savesInFlight })

  // The back link saves first, then navigates, so the list it lands on
  // already shows the latest draft. If a save fails it stays put, with any
  // retryable fields queued again, so nothing is lost.
  async function handleBack(e) {
    // Ctrl/Cmd/Shift/Alt-click keeps the browser's usual new tab or
    // window; this tab stays in the editor, so nothing needs saving yet.
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
    e.preventDefault()
    // A second click while the first is still saving would otherwise
    // leave before that save lands.
    if (leaving.current) return
    leaving.current = true
    clearTimeout(autosaveTimer.current)
    try {
      // Let draft saves already on their way (e.g. a sidebar field's blur
      // save) finish first: one that failed for a temporary reason put its
      // fields back, and they go out again below. One the server refused
      // (e.g. a reserved URL) keeps the editor open so it can be fixed.
      let refused = null
      while (draftSaves.current.size) {
        const results = await Promise.allSettled([...draftSaves.current])
        refused ??= results.find(r => r.status === 'rejected' && isRefusal(r.reason))?.reason
      }
      const fields = takeUnsent()
      if (Object.keys(fields).length) await saveDraft(fields, { requeue: true })
      if (refused) throw refused
      navigate('/admin/blog/posts')
    } catch (err) {
      leaving.current = false
      // A refused value is already off the waiting list, so a second click
      // leaves without it; anything else was queued again and retries.
      addToast({
        message: err.message || 'Failed to save',
        subtext: isRefusal(err) ? 'Fix it, or click back again to leave without it.' : undefined,
      })
    }
  }

  function scheduleSave(fields) {
    if (status !== 'draft') return
    setDraftStatus('draft')
    pendingFields.current = { ...pendingFields.current, ...fields }
    clearTimeout(autosaveTimer.current)
    autosaveTimer.current = setTimeout(async () => {
      const savingIndicatorTimer = setTimeout(() => setDraftStatus('saving'), 200)
      try {
        // Taken off the waiting list while it's sent: anything typed
        // meanwhile queues up for the next save, and a failure puts these
        // fields back unless the server refused them.
        await saveDraft(flushPending(), { requeue: true })
        clearTimeout(savingIndicatorTimer)
        setDraftStatus('draft-saved')
      } catch (err) {
        clearTimeout(savingIndicatorTimer)
        setDraftStatus('draft')
        if (!saveErrorShown.current && !leaving.current) {
          saveErrorShown.current = true
          addToast({ message: err.message || 'Failed to save' })
        }
      }
    }, AUTOSAVE_DELAY)
  }

  // Records sidebar text as it's typed (drafts only), so leaving without
  // clicking out of the field still sends it.
  function noteSidebarEdit(fields) {
    if (status === 'draft') unsavedSidebar.current = { ...unsavedSidebar.current, ...fields }
  }

  // ── Field handlers ───────────────────────────────────────────────────────────

  function markDirty() {
    if (status !== 'draft') setIsDirty(true)
  }

  function handleTitleChange(e) {
    const newTitle = e.target.value
    setTitle(newTitle)
    markDirty()
    if (!slugEdited.current) {
      const autoSlug = slugify(newTitle)
      setSlug(autoSlug)
      scheduleSave({ title: newTitle, slug: autoSlug })
    } else {
      scheduleSave({ title: newTitle })
    }
  }

  function handleSlugChange(e) {
    slugEdited.current = true
    setSlug(e.target.value)
    noteSidebarEdit({ slug: e.target.value })
    markDirty()
  }

  function handleContentChange(html) {
    setContentHtml(html)
    markDirty()
    if (!excerptEdited.current) {
      const autoExcerpt = extractExcerpt(html)
      setExcerpt(autoExcerpt)
      scheduleSave({ content_html: html, excerpt: autoExcerpt })
    } else {
      scheduleSave({ content_html: html })
    }
  }

  function handleExcerptChange(e) {
    excerptEdited.current = true
    setExcerpt(e.target.value)
    noteSidebarEdit({ excerpt: e.target.value })
    markDirty()
  }

  function handleSidebarSave(overrideDatePart, overrideFields = {}) {
    if (status !== 'draft') return
    const dp = typeof overrideDatePart === 'string' ? overrideDatePart : publishDatePart
    unsavedSidebar.current = null
    saveDraft({
      ...flushPending(),
      slug,
      excerpt,
      meta_description: metaDescription,
      scrollable_nav_enabled: scrollableNavEnabled,
      font_family: fontFamily,
      publish_date: combineDate(dp),
      thumbnail_filename: thumbnailFilename || null,
      thumbnail_caption: thumbnailCaption || null,
      thumbnail_width: thumbnailWidth || null,
      thumbnail_height: thumbnailHeight || null,
      list_thumbnail_filename: listThumbnailFilename || null,
      list_thumbnail_auto: listThumbnailAuto,
      category_id: categoryId || null,
      ...overrideFields,
    }, { requeue: true }).catch(err => {
      if (!saveErrorShown.current && !leaving.current) {
        saveErrorShown.current = true
        addToast({ message: err.message || 'Failed to save' })
      }
    })
  }

  async function handleThumbnailUpload(e) {
    const file = e.target.files?.[0]
    if (!file) return
    const formData = new FormData()
    formData.append('file', file)
    const res = await fetch('/api/admin/upload', {
      method: 'POST',
      credentials: 'include',
      body: formData,
    })
    if (res.ok) {
      const { filename } = await res.json()
      setThumbnailFilename(filename)
      const img = new Image()
      img.onload = () => {
        setThumbnailWidth(img.naturalWidth)
        setThumbnailHeight(img.naturalHeight)
      }
      img.src = `/api/uploads/${filename}`
      markDirty()
    }
    e.target.value = ''
  }

  function handlePickListThumbnail(e) {
    const file = e.target.files?.[0]
    if (!file) return
    setListThumbnailCropSrc(URL.createObjectURL(file))
    e.target.value = ''
  }

  function closeListThumbnailCropper() {
    if (listThumbnailCropSrc) URL.revokeObjectURL(listThumbnailCropSrc)
    setListThumbnailCropSrc(null)
  }

  async function handleListThumbnailCropped(blob) {
    const file = new File([blob], 'thumbnail.png', { type: blob.type || 'image/png' })
    const data = await handleUploadFull(file)
    setListThumbnailFilename(data.filename)
    setListThumbnailAuto(false)
    closeListThumbnailCropper()
    markDirty()
    handleSidebarSave(undefined, { list_thumbnail_filename: data.filename, list_thumbnail_auto: false })
  }

  function handleDeleteListThumbnail() {
    setListThumbnailFilename('')
    markDirty()
    handleSidebarSave(undefined, { list_thumbnail_filename: null })
  }

  // ── Publish flow ─────────────────────────────────────────────────────────────

  function openPublishDialog() {
    setPublishChoice('now')
    setDialogDatePart(publishDatePart)
    setDialogTimePart(publishTimePart)
    setPublishDialog('options')
  }

  async function handlePublishConfirm() {
    slugEdited.current = true
    setPublishSaving(true)
    // Publish carries everything still unsent, so nothing is left over to
    // be saved again (as an extra edit) once the editor closes.
    const unsent = takeUnsent()
    const isScheduled = publishChoice === 'later'
    const publishDate = isScheduled ? combineDateFromDialog() : localNowString()
    try {
      const data = await save({
        ...unsent,
        status: isScheduled ? 'scheduled' : 'published',
        publish_date: publishDate,
        slug,
        excerpt,
        meta_description: metaDescription,
        scrollable_nav_enabled: scrollableNavEnabled,
        font_family: fontFamily,
        thumbnail_filename: thumbnailFilename || null,
        thumbnail_caption: thumbnailCaption || null,
        thumbnail_width: thumbnailWidth || null,
        thumbnail_height: thumbnailHeight || null,
        list_thumbnail_filename: listThumbnailFilename || null,
        list_thumbnail_auto: listThumbnailAuto,
        category_id: categoryId || null,
      })
      setPublishDialog(null)
      navigate('/admin/blog/posts', {
        state: {
          publishConfirm: {
            slug: data.slug,
            title: data.title,
            isScheduled,
            publishDate: data.publish_date,
          },
        },
      })
    } catch (err) {
      // Nothing was saved: put the unsent fields back so they still are.
      pendingFields.current = { ...unsent, ...pendingFields.current }
      addToast({ message: err.message || 'Failed to publish post' })
      setPublishSaving(false)
    }
  }

  // ── Revert (unpublish / unschedule) ──────────────────────────────────────────

  async function handleRevertConfirm() {
    setRevertSaving(true)
    try {
      await save({ status: 'draft' })
      setStatus('draft')
      setDraftStatus('draft')
      setRevertDialog(false)
      setIsDirty(false)
      addToast({ message: 'Post reverted to a draft.' })
    } catch {
      setRevertSaving(false)
    }
  }

  // ── Update (published/scheduled) ─────────────────────────────────────────────

  async function handleUpdate() {
    const savingIndicatorTimer = setTimeout(() => setUpdateSaving(true), 200)
    try {
      const data = await save({
        slug,
        excerpt,
        meta_description: metaDescription,
        scrollable_nav_enabled: scrollableNavEnabled,
        font_family: fontFamily,
        publish_date: combineDate(),
        thumbnail_filename: thumbnailFilename || null,
        thumbnail_caption: thumbnailCaption || null,
        thumbnail_width: thumbnailWidth || null,
        thumbnail_height: thumbnailHeight || null,
        list_thumbnail_filename: listThumbnailFilename || null,
        list_thumbnail_auto: listThumbnailAuto,
        category_id: categoryId || null,
        content_html: contentHtml,
        title,
      })
      setIsDirty(false)
      if (status === 'scheduled') {
        const tz = tzAbbr()
        const d = new Date(data.publish_date)
        const time = d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true })
        const month = MONTHS_SHORT[d.getMonth()]
        const day = d.getDate()
        const year = d.getFullYear()
        addToast({ message: 'Post scheduled', subtext: `Will be published on ${month} ${day}, ${year} at ${time} (${tz})` })
      } else {
        addToast({
          message: 'Post updated',
          subtext: 'View on site',
          subtextHref: `/${data.slug}`,
        })
      }
    } catch (err) {
      addToast({ message: err.message || 'Failed to update post' })
    } finally {
      clearTimeout(savingIndicatorTimer)
      setUpdateSaving(false)
    }
  }

  // ── Delete ───────────────────────────────────────────────────────────────────

  async function handleDelete() {
    setDeleting(true)
    const res = await fetch(`/api/admin/blog/posts/${id}`, { method: 'DELETE', credentials: 'include' })
    if (!res.ok) {
      const data = await res.json().catch(() => ({}))
      addToast({ message: data.error || 'Failed to delete post' })
      setDeleting(false)
      return
    }
    navigate('/admin/blog/posts', { state: { deleted: true } })
  }

  if (loading) return <div className="p-8 text-gray-400">Loading…</div>

  const wordCount = countWords(contentHtml)
  const publishDateIso = combineDate()

  // ── Header status indicator ──────────────────────────────────────────────────

  function HeaderStatus() {
    if (status === 'published') {
      return (
        <a
          href={`/${post?.slug}`}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 text-xs text-gray-500 hover:text-gray-800 hover:font-semibold transition-all"
        >
          <span className="translate-y-[2px]">Published</span>
          <ExternalLink size={12} className="shrink-0" />
        </a>
      )
    }
    if (status === 'scheduled') {
      return (
        <span
          className="text-xs leading-none font-medium cursor-default transition-all translate-y-[2px]"
          style={{ color: '#30cf43' }}
          onMouseEnter={() => setScheduledHover(true)}
          onMouseLeave={() => setScheduledHover(false)}
        >
          Scheduled
          {scheduledHover && publishDateIso && (
            <span className="text-gray-400 font-normal ml-1">{formatScheduledHover(publishDateIso)}</span>
          )}
        </span>
      )
    }
    // draft
    if (draftStatus === 'new') return <span className="text-xs leading-none text-gray-400 translate-y-[2px]">New</span>
    if (draftStatus === 'saving') return <span className="text-xs leading-none text-gray-400 translate-y-[2px]">Saving...</span>
    if (draftStatus === 'draft-saved') return <span className="text-xs leading-none text-gray-400 translate-y-[2px]">Draft - Saved</span>
    if (draftStatus === 'draft') return <span className="text-xs leading-none text-gray-400 translate-y-[2px]">Draft</span>
    return null
  }

  // ── Action buttons ───────────────────────────────────────────────────────────

  function ActionButtons() {
    const isContributor = admin?.role === 'contributor'

    if (status === 'draft') {
      return (
        <Tooltip content={isContributor ? 'Editors must review and publish your post' : undefined}>
          <button
            onClick={isContributor ? undefined : openPublishDialog}
            disabled={isContributor}
            className={`rounded-md bg-white px-4 py-1.5 text-sm font-medium transition-colors ${
              isContributor
                ? 'text-gray-400 opacity-50'
                : 'text-green-600 hover:bg-gray-100'
            }`}
          >
            Publish
          </button>
        </Tooltip>
      )
    }

    const revertLabel = status === 'scheduled' ? 'Unschedule' : 'Unpublish'

    return (
      <>
        <button
          onClick={handleUpdate}
          disabled={!isDirty || updateSaving}
          className="rounded-md bg-white px-4 py-1.5 text-sm font-medium text-gray-800 hover:bg-gray-100 disabled:opacity-40 transition-colors"
        >
          {updateSaving ? 'Updating...' : 'Update'}
        </button>
        <Tooltip content={isContributor ? 'Only Editors and above can unpublish posts' : undefined}>
          <button
            onClick={isContributor ? undefined : () => setRevertDialog(true)}
            disabled={isContributor}
            className={`rounded-md bg-white px-4 py-1.5 text-sm font-medium transition-colors ${
              isContributor
                ? 'text-gray-400 opacity-50'
                : 'text-gray-600 hover:bg-gray-100'
            }`}
          >
            {revertLabel}
          </button>
        </Tooltip>
      </>
    )
  }

  // ── Mobile action menu (pencil icon → popover) ─────────────────────────────────

  function MobileActionsMenu() {
    const isContributor = admin?.role === 'contributor'
    const revertLabel = status === 'scheduled' ? 'Unschedule' : 'Unpublish'

    return (
      <Popover
        trigger={
          <button
            className="rounded-md p-1.5 text-gray-400 hover:text-gray-700 hover:bg-gray-100 transition-colors"
            aria-label="Post actions"
          >
            <Pencil size={16} strokeWidth={1.5} />
          </button>
        }
        align="end"
      >
        {({ close }) => (
          <div className="py-1">
            {status === 'draft' ? (
              <button
                onClick={() => {
                  close()
                  if (isContributor) { addToast({ message: 'Contributors cannot publish posts.' }); return }
                  openPublishDialog()
                }}
                className={`w-full text-left px-3 py-2 text-sm transition-colors ${
                  isContributor ? 'text-gray-300' : 'text-green-600 hover:bg-gray-50'
                }`}
              >
                Publish
              </button>
            ) : (
              <>
                <button
                  onClick={() => { close(); handleUpdate() }}
                  disabled={!isDirty || updateSaving}
                  className="w-full text-left px-3 py-2 text-sm text-gray-800 hover:bg-gray-50 disabled:opacity-40 transition-colors"
                >
                  {updateSaving ? 'Updating...' : 'Update'}
                </button>
                <button
                  onClick={() => {
                    close()
                    if (isContributor) { addToast({ message: `Contributors cannot ${revertLabel.toLowerCase()} posts.` }); return }
                    setRevertDialog(true)
                  }}
                  className={`w-full text-left px-3 py-2 text-sm transition-colors ${
                    isContributor ? 'text-gray-300' : 'text-gray-600 hover:bg-gray-50'
                  }`}
                >
                  {revertLabel}
                </button>
              </>
            )}
          </div>
        )}
      </Popover>
    )
  }

  return (
    <div className="flex flex-col h-screen">
      {/* Header */}
      <div className="sticky top-0 z-[10000] flex items-center gap-3 px-5 py-3 bg-white border-b border-gray-200 shrink-0">
        <Link to="/admin/blog/posts" onClick={handleBack} className="inline-flex items-center gap-1 text-sm text-gray-400 hover:text-gray-700 shrink-0">
          <ArrowLeft size={14} strokeWidth={1.5} />Posts
        </Link>
        <HeaderStatus />
        <div className="flex-1" />
        <div className="flex items-center gap-2 shrink-0">
          <div className="hidden md:flex items-center gap-2">
            <ActionButtons />
          </div>
          <div className="md:hidden">
            <MobileActionsMenu />
          </div>
          <Tooltip content={panelOpen ? 'Hide settings' : 'Show settings'}>
            <button
              onClick={() => setPanelOpen(v => !v)}
              className="rounded-md p-1.5 text-gray-400 hover:text-gray-700 hover:bg-gray-100 transition-colors"
            >
              <PanelRight size={16} strokeWidth={1.5} />
            </button>
          </Tooltip>
        </div>
      </div>

      {/* Body */}
      <div className="flex flex-1 overflow-hidden relative">
        {/* Editor area */}
        <div ref={scrollContainerRef} className="flex-1 overflow-y-auto bg-white relative editor-scroll-area">
          <div className="max-w-3xl mx-auto px-6 pt-10">
            {/* Feature Image */}
            {thumbnailFilename ? (
              <div className="relative group mb-6">
                <div className="max-w-[740px] mx-auto rounded-lg overflow-hidden">
                  <img
                    src={`/api/uploads/${thumbnailFilename}`}
                    alt="Feature image"
                    width={thumbnailWidth || undefined}
                    height={thumbnailHeight || undefined}
                    className="max-w-full max-h-[600px] w-auto h-auto block"
                  />
                </div>
                <div className="absolute top-2 right-2 opacity-0 group-hover:opacity-100 transition-opacity flex gap-1 bg-white border border-gray-200 rounded-lg shadow-sm p-1">
                  <button
                    type="button"
                    onClick={() => featureImageInputRef.current?.click()}
                    className="w-6 h-6 rounded-md border border-gray-200 flex items-center justify-center hover:bg-gray-100 transition-colors"
                    aria-label="Replace feature image"
                  >
                    <Upload size={12} className="text-gray-500" />
                  </button>
                  <button
                    type="button"
                    onClick={() => { setThumbnailFilename(null); markDirty() }}
                    className="w-6 h-6 rounded-md border border-gray-200 flex items-center justify-center hover:bg-red-50 hover:border-red-200 transition-colors"
                    aria-label="Remove feature image"
                  >
                    <Trash2 size={12} className="text-red-400" />
                  </button>
                </div>
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  ref={featureImageInputRef}
                  onChange={handleThumbnailUpload}
                />
                <input
                  type="text"
                  value={thumbnailCaption}
                  onChange={e => { setThumbnailCaption(e.target.value); noteSidebarEdit({ thumbnail_caption: e.target.value || null }); markDirty() }}
                  onBlur={handleSidebarSave}
                  placeholder="Type caption for feature image (optional)"
                  className="w-full text-sm text-gray-500 text-center bg-transparent border-0 outline-none py-2 px-4 placeholder-gray-400"
                />
              </div>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => featureImageInputRef.current?.click()}
                  className="w-full mb-6 py-3 text-sm text-gray-400 bg-white hover:bg-gray-50 transition-colors rounded-lg flex items-center justify-center gap-1.5"
                >
                  <Plus size={14} />
                  Add feature image
                </button>
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  ref={featureImageInputRef}
                  onChange={handleThumbnailUpload}
                />
              </>
            )}
            <textarea
              ref={titleRef}
              rows={1}
              value={title}
              onChange={handleTitleChange}
              placeholder="Post title"
              className="w-full resize-none overflow-hidden text-[34px] lg:text-[42px] font-bold text-gray-900 outline-none border-none bg-transparent placeholder-gray-300 leading-[42.5px] lg:leading-[52.5px] pb-4"
              onKeyDown={e => {
                if (e.key === 'Enter') {
                  e.preventDefault()
                  editorRef.current?.focusAtStart()
                }
              }}
            />
          </div>
          <RichTextEditor
            ref={editorRef}
            key={post?.id}
            initialHtml={contentHtml}
            onChange={handleContentChange}
            placeholder=""
            fontFamily={fontFamily}
          />
          <div style={{ height: '33vh' }} onClick={() => {
            editorRef.current?.focusAtEnd()
            requestAnimationFrame(() => {
              scrollContainerRef.current?.scrollTo({ top: scrollContainerRef.current.scrollHeight })
            })
          }} />
        </div>

        {/* Backdrop - mobile only, dismisses the overlay sidebar */}
        {panelOpen && (
          <div
            className="lg:hidden absolute inset-0 z-40 bg-black/20"
            onClick={() => setPanelOpen(false)}
          />
        )}

        {/* Settings sidebar - overlay on mobile, push on md+ */}
        <div className={`absolute lg:static inset-y-0 right-0 z-50 lg:z-auto shrink-0 overflow-hidden transition-all duration-200 ${panelOpen ? 'w-80' : 'w-0'}`}>
        <div className="w-80 h-full border-l border-gray-200 bg-gray-50 overflow-y-auto p-4 flex flex-col gap-4">
          <h3 className="text-xs font-semibold text-gray-500 uppercase tracking-wide">Post settings</h3>

          {/* Author (display-only, always the Owner) */}
          <div className="flex flex-col gap-1">
            <p className="text-sm font-medium text-gray-700">Author</p>
            {owner ? (
              <div className="flex items-center gap-2">
                {owner.avatar_filename ? (
                  <img src={`/api/uploads/${owner.avatar_filename}`} className="w-6 h-6 rounded-full object-cover" alt={owner.full_name} />
                ) : (
                  <div className="w-6 h-6 rounded-full bg-gray-200 flex items-center justify-center leading-none text-[10px] font-semibold text-gray-600">
                    <span className="scale-125">{getInitials(owner.full_name)}</span>
                  </div>
                )}
                <span className="text-sm text-gray-900">{owner.full_name}</span>
              </div>
            ) : (
              <span className="text-sm text-gray-400">–</span>
            )}
            <p className="text-xs text-gray-400">Edit the Owner account to change the author</p>
          </div>

          <Field label="Post URL">
            <SlugUrlField
              value={slug}
              onChange={handleSlugChange}
              onBlur={handleSidebarSave}
              domain={siteConfig?.domain}
              className="text-xs"
            />
          </Field>

          <Field label="Excerpt">
            <Textarea
              value={excerpt}
              onChange={handleExcerptChange}
              onBlur={handleSidebarSave}
              rows={3}
              placeholder="Short description for post lists…"
            />
          </Field>

          <Field label="Meta description">
            <Textarea
              value={metaDescription}
              onChange={e => { setMetaDescription(e.target.value); noteSidebarEdit({ meta_description: e.target.value }); markDirty() }}
              onBlur={handleSidebarSave}
              rows={3}
              placeholder="SEO description…"
            />
          </Field>

          <Field label="Category">
            <FilterCombobox
              value={categoryId}
              onChange={v => { setCategoryId(v); markDirty(); handleSidebarSave(undefined, { category_id: v }) }}
              options={categories.map(c => ({ value: c.id, label: c.name }))}
              placeholder="No category"
              className="w-full"
            />
          </Field>

          <Field label="Font family">
            <div className={fontFamilyButtonGroup}>
              <Tooltip content="Default">
                <button
                  type="button"
                  className={fontFamilyButton(fontFamily === 'default')}
                  onClick={() => { setFontFamily('default'); markDirty(); handleSidebarSave(undefined, { font_family: 'default' }) }}
                >
                  <Type size={15} />
                </button>
              </Tooltip>
              <Tooltip content="Sans-serif">
                <button
                  type="button"
                  className={fontFamilyButton(fontFamily === 'sans')}
                  onClick={() => { setFontFamily('sans'); markDirty(); handleSidebarSave(undefined, { font_family: 'sans' }) }}
                >
                  <BookA size={15} />
                </button>
              </Tooltip>
              <Tooltip content="Serif">
                <button
                  type="button"
                  className={fontFamilyButton(fontFamily === 'serif')}
                  onClick={() => { setFontFamily('serif'); markDirty(); handleSidebarSave(undefined, { font_family: 'serif' }) }}
                >
                  <BookType size={15} />
                </button>
              </Tooltip>
            </div>
          </Field>

          <Field label="Post Thumbnail">
            <Toggle
              label="Enable thumbnail"
              checked={listThumbnailAuto}
              onChange={v => {
                setListThumbnailAuto(v)
                if (!v) setListThumbnailFilename('')
                markDirty()
                handleSidebarSave(undefined, { list_thumbnail_auto: v, ...(v ? {} : { list_thumbnail_filename: null }) })
              }}
            />
            {listThumbnailFilename ? (
              <div className="relative mt-2 w-40">
                <img
                  src={`/api/uploads/${listThumbnailFilename}`}
                  alt="Post thumbnail"
                  className="w-40 aspect-[7/5] object-cover rounded"
                />
                <Tooltip content="Delete thumbnail">
                  <button
                    type="button"
                    onClick={handleDeleteListThumbnail}
                    className="absolute top-1 right-1 w-5 h-5 rounded-md bg-white/90 border border-gray-200 flex items-center justify-center hover:bg-red-50 hover:border-red-200 transition-colors"
                    aria-label="Delete post thumbnail"
                  >
                    <Trash2 size={11} className="text-red-400" />
                  </button>
                </Tooltip>
              </div>
            ) : (
              <Tooltip content="Upload thumbnail">
                <button
                  type="button"
                  onClick={() => listThumbnailInputRef.current?.click()}
                  className="mt-2 w-8 h-8 rounded-md border border-gray-200 flex items-center justify-center text-gray-500 hover:bg-gray-100 hover:text-gray-700 transition-colors"
                  aria-label="Upload thumbnail"
                >
                  <Upload size={14} />
                </button>
              </Tooltip>
            )}
            <input
              type="file"
              accept="image/*"
              className="hidden"
              ref={listThumbnailInputRef}
              onChange={handlePickListThumbnail}
            />
          </Field>
          {listThumbnailCropSrc && (
            <AvatarCropperModal
              imageSrc={listThumbnailCropSrc}
              onCancel={closeListThumbnailCropper}
              onCropped={handleListThumbnailCropped}
              cropShape="rect"
              aspect={7 / 5}
              title="Crop post thumbnail"
            />
          )}

          <Toggle
            label="Scrollable header navigation"
            checked={scrollableNavEnabled}
            onChange={v => { setScrollableNavEnabled(v); markDirty(); handleSidebarSave(undefined, { scrollable_nav_enabled: v }) }}
          />

          <PublishDateField
            datePart={publishDatePart}
            timePart={publishTimePart}
            onDateChange={v => { setPublishDatePart(v); markDirty() }}
            onTimeChange={v => { setPublishTimePart(v); markDirty() }}
            onBlur={handleSidebarSave}
          />

          {post && (
            <button
              onClick={() => setDeleteDialog(true)}
              className="w-full rounded-md border border-red-400 px-3 py-2 text-xs text-center text-red-500 hover:bg-red-50 transition-colors block"
            >
              Delete post
            </button>
          )}
        </div>
        </div>
      </div>

      {/* Dialogs */}
      {publishDialog === 'options' && (
        <PublishDialog
          publishChoice={publishChoice}
          onChoiceChange={setPublishChoice}
          datePart={dialogDatePart}
          timePart={dialogTimePart}
          onDateChange={setDialogDatePart}
          onTimeChange={setDialogTimePart}
          onDateBlur={() => {}}
          onClose={() => setPublishDialog(null)}
          onContinue={() => setPublishDialog('review')}
        />
      )}

      {publishDialog === 'review' && (
        <FinalReviewDialog
          publishChoice={publishChoice}
          publishDate={combineDateFromDialog()}
          onBack={() => setPublishDialog('options')}
          onClose={() => setPublishDialog(null)}
          onConfirm={handlePublishConfirm}
          saving={publishSaving}
        />
      )}

      {revertDialog && (
        <RevertDialog
          type={status}
          publishDate={publishDateIso}
          onClose={() => setRevertDialog(false)}
          onConfirm={handleRevertConfirm}
          saving={revertSaving}
        />
      )}

      {deleteDialog && (
        <DeleteDialog
          onClose={() => setDeleteDialog(false)}
          onConfirm={handleDelete}
          deleting={deleting}
        />
      )}

      {/* Word count */}
      <div className="fixed bottom-4 pointer-events-none transition-all duration-200" style={{ right: panelOpen ? '320px' : '16px' }}>
        <span className="text-xs text-gray-300 pr-4">
          {wordCount === 1 ? '1 word' : `${wordCount} words`}
        </span>
      </div>
    </div>
  )
}
