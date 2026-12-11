import { useState, useEffect, useCallback, useRef } from 'react'
import { useParams, useNavigate, Link } from 'react-router'
import { ArrowLeft, ExternalLink, PanelRight, Pencil, X, Type, BookA, BookType, RectangleHorizontal, RectangleVertical, Globe } from 'lucide-react'
import RichTextEditor from '../../components/admin/editor'
import { Field, Textarea, Toggle } from '../../components/admin/AdminPage'
import SlugUrlField from '../../components/admin/SlugUrlField'
import { Tooltip } from '../../components/ui/Tooltip'
import Popover from '../../components/ui/Popover'
import { useToast } from '../../context/ToastContext'
import { useSiteConfig } from '../../hooks/useSiteConfig'
import { useAdminAuth } from '../../context/AdminAuthContext'
import useSaveOnUnload from '../../hooks/useSaveOnUnload'
import { getInitials } from '../../utils/getInitials'
import { extractExcerpt } from '../../utils/extractExcerpt'

const AUTOSAVE_DELAY = 2000

// A 4xx save failure, other than a lapsed session or rate limit, means the
// server refused a value for good (a reserved URL, a deleted category):
// sending it again can't succeed, so it isn't retried.
function isRefusal(err) {
  return err.status >= 400 && err.status < 500 && ![401, 408, 429].includes(err.status)
}

const toggleGroup = 'flex self-start gap-0.5 bg-gray-100 rounded-lg p-0.5'
const toggleButton = (active) => `p-1.5 rounded-md transition-colors ${active ? 'bg-white text-gray-800 shadow-sm' : 'text-gray-500 hover:text-gray-700'}`

function slugify(text) {
  return text
    .toLowerCase()
    .trim()
    .replace(/[^\w\s-]/g, '')
    .replace(/[\s_]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

function countWords(html) {
  const text = new DOMParser().parseFromString(html, 'text/html').body.textContent || ''
  const words = text.trim().split(/\s+/).filter(Boolean)
  return words.length
}

// ── Publish Dialog ────────────────────────────────────────────────────────────

function PublishDialog({ onClose, onConfirm, saving }) {
  return (
    <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50">
      <div className="bg-white rounded-xl shadow-lg w-full max-w-sm p-6 flex flex-col gap-4">
        <div className="flex items-center justify-between">
          <h3 className="font-semibold text-gray-900">Publish page?</h3>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600"><X size={16} /></button>
        </div>
        <p className="text-sm text-gray-500">Your page will be published on your site.</p>
        <div className="flex items-center gap-3">
          <button
            onClick={onConfirm}
            disabled={saving}
            className="rounded-md bg-green-600 px-4 py-2 text-sm font-medium text-white hover:bg-green-700 disabled:opacity-50 transition-colors"
          >
            {saving ? 'Publishing…' : 'Publish page'}
          </button>
          <button
            onClick={onClose}
            className="rounded-md border border-gray-200 px-4 py-2 text-sm text-gray-500 hover:bg-gray-50 transition-colors"
          >
            Cancel
          </button>
        </div>
      </div>
    </div>
  )
}

// ── Unpublish Dialog ──────────────────────────────────────────────────────────

function RevertDialog({ onClose, onConfirm, saving }) {
  return (
    <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50">
      <div className="bg-white rounded-xl shadow-lg w-full max-w-sm p-6 flex flex-col gap-4">
        <div className="flex items-center justify-between">
          <h3 className="font-semibold text-gray-900">Unpublish</h3>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600"><X size={16} /></button>
        </div>
        <div className="flex flex-col gap-2">
          <p className="text-base font-medium text-gray-800">This page has been published</p>
          <p className="text-sm text-gray-500">Unpublishing reverts it to a private draft. It will no longer be reachable on your site.</p>
        </div>
        <button
          onClick={onConfirm}
          disabled={saving}
          className="self-start rounded-md border border-gray-200 px-4 py-2 text-sm font-medium text-green-600 hover:bg-gray-50 disabled:opacity-50 transition-colors"
        >
          {saving ? 'Reverting…' : 'Unpublish and revert to a private draft'}
        </button>
      </div>
    </div>
  )
}

// ── Delete Confirmation Dialog ────────────────────────────────────────────────

function DeleteDialog({ onClose, onConfirm, deleting, docsSectionName }) {
  return (
    <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50">
      <div className="bg-white rounded-xl shadow-lg w-full max-w-sm p-6 flex flex-col gap-4">
        <h3 className="font-semibold text-gray-900">Delete page?</h3>
        <p className="text-sm text-gray-500">This will permanently delete the page.</p>
        {docsSectionName && (
          <p className="text-sm text-gray-500">It will also be removed from the "{docsSectionName}" docs section.</p>
        )}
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

export default function AdminPageEditorPage() {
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

  const [page, setPage] = useState(null)
  const [loading, setLoading] = useState(true)
  const [status, setStatus] = useState('draft')

  const [draftStatus, setDraftStatus] = useState('new') // new | draft | saving | draft-saved
  const [isDirty, setIsDirty] = useState(false)
  const [updateSaving, setUpdateSaving] = useState(false)

  const [publishDialog, setPublishDialog] = useState(false)
  const [publishSaving, setPublishSaving] = useState(false)
  const [revertDialog, setRevertDialog] = useState(false)
  const [revertSaving, setRevertSaving] = useState(false)
  const [deleteDialog, setDeleteDialog] = useState(false)
  const [deleting, setDeleting] = useState(false)

  // Settings panel visibility — closed by default below the `lg` breakpoint
  // where it renders as an overlay, so opening the editor doesn't immediately
  // cover the content on mobile.
  const [panelOpen, setPanelOpen] = useState(() => (
    typeof window === 'undefined' || window.matchMedia('(min-width: 1024px)').matches
  ))
  const [faviconFailed, setFaviconFailed] = useState(false)
  useEffect(() => setFaviconFailed(false), [siteConfig?.favicon_filename])

  const [title, setTitle] = useState('')
  const [contentHtml, setContentHtml] = useState('')
  const [slug, setSlug] = useState('')
  const [metaDescription, setMetaDescription] = useState('')
  const [scrollableNavEnabled, setScrollableNavEnabled] = useState(false)
  const [pageWidth, setPageWidth] = useState('regular')
  const [fontFamily, setFontFamily] = useState('default')

  const autosaveTimer = useRef(null)
  const pendingFields = useRef({})
  // Chains save() calls so their requests always reach the server in the
  // order they were made — without this, a slow earlier request (e.g. a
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
  // Same pattern as AdminPageContentEditor.jsx's metaEdited: auto-fill meta
  // description from content until the admin types their own — starts true
  // when the saved value already looks hand-written (doesn't match what
  // auto-extraction would currently produce) so an existing manual
  // description isn't clobbered the moment the page loads.
  const metaEdited = useRef(false)
  // Suppresses repeat toasts for the same ongoing failure — scheduleSave
  // retries every AUTOSAVE_DELAY regardless of whether the last attempt
  // failed, so without this a persistent failure (e.g. the page got
  // published elsewhere mid-edit, now permanently 403ing) would pop a new
  // toast every ~2s for as long as the admin keeps typing. Reset to false
  // the moment any save succeeds again.
  const saveErrorShown = useRef(false)
  const editorRef = useRef(null)
  const scrollContainerRef = useRef(null)
  const titleRef = useRef(null)

  useEffect(() => {
    const el = titleRef.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${el.scrollHeight}px`
  }, [title])

  useEffect(() => {
    fetch(`/api/admin/pages/${id}`, { credentials: 'include' })
      .then(r => r.json())
      .then(data => {
        setPage(data)
        const isNew = (data.title === 'Untitled' || !data.title) && !data.content_html
        setTitle(isNew ? '' : data.title || '')
        setSlug(data.slug || '')
        slugEdited.current = !/^untitled(-\d+)?$/.test(data.slug || '')
        setMetaDescription(data.meta_description || '')
        metaEdited.current = !!(data.meta_description && data.meta_description !== extractExcerpt(data.content_html || ''))
        setScrollableNavEnabled(!!data.scrollable_nav_enabled)
        setPageWidth(data.page_width || 'regular')
        setFontFamily(data.font_family || 'default')
        const s = data.status || 'draft'
        setStatus(s)
        setContentHtml(data.content_html || '')
        setDraftStatus(s === 'draft' ? (isNew ? 'new' : 'draft') : 'idle')
        setLoading(false)
        // Contributors can't save changes to a page once it's published
        // (see update_page), and it's already live on the public site
        // regardless — sitting in the editor at that point is just a dead
        // end, so redirect away entirely rather than showing a read-only
        // view nobody asked for.
        if (admin?.role === 'contributor' && (data.author_id !== admin.id || (data.status || 'draft') !== 'draft')) {
          navigate('/admin/pages', { replace: true })
        }
      })
  }, [id])

  // ── Save helper ──────────────────────────────────────────────────────────────

  const save = useCallback((fields) => {
    const run = async () => {
      const res = await fetch(`/api/admin/pages/${id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify(fields),
      })
      const data = await res.json()
      if (!res.ok) throw Object.assign(new Error(data.error || 'Save failed'), { status: res.status })
      saveErrorShown.current = false
      // slug_collided means the backend silently suffixed a taken slug rather
      // than rejecting the save — only worth a toast once the admin has taken
      // manual ownership of the slug (typed into the URL field, or reached
      // publish/update, where slugEdited is forced true); a still-automatic,
      // title-derived slug should keep resolving silently.
      if (data.slug_collided && slugEdited.current) {
        addToast({ message: 'That URL is already taken', subtext: `Saved as "${data.slug}" instead.` })
      }
      setPage(data)
      setSlug(data.slug)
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

  useSaveOnUnload({ url: `/api/admin/pages/${id}`, takeUnsent, saveDraft, savesInFlight })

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
      navigate('/admin/pages')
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
    if (!metaEdited.current) {
      const autoMeta = extractExcerpt(html)
      setMetaDescription(autoMeta)
      scheduleSave({ content_html: html, meta_description: autoMeta })
    } else {
      scheduleSave({ content_html: html })
    }
  }

  function handleMetaChange(e) {
    metaEdited.current = true
    setMetaDescription(e.target.value)
    noteSidebarEdit({ meta_description: e.target.value })
    markDirty()
  }

  function handleSidebarSave(overrideFields = {}) {
    if (status !== 'draft') return
    unsavedSidebar.current = null
    saveDraft({
      ...flushPending(),
      slug,
      meta_description: metaDescription,
      scrollable_nav_enabled: scrollableNavEnabled,
      page_width: pageWidth,
      font_family: fontFamily,
      ...overrideFields,
    }, { requeue: true }).catch(err => {
      if (!saveErrorShown.current && !leaving.current) {
        saveErrorShown.current = true
        addToast({ message: err.message || 'Failed to save' })
      }
    })
  }

  // ── Publish flow ─────────────────────────────────────────────────────────────

  async function handlePublishConfirm() {
    slugEdited.current = true
    setPublishSaving(true)
    // Publish carries everything still unsent, so nothing is left over to
    // be saved again (as an extra edit) once the editor closes.
    const unsent = takeUnsent()
    try {
      const data = await save({
        ...unsent,
        status: 'published',
        title,
        slug,
        content_html: contentHtml,
        meta_description: metaDescription,
        scrollable_nav_enabled: scrollableNavEnabled,
        page_width: pageWidth,
        font_family: fontFamily,
      })
      setPublishDialog(false)
      navigate('/admin/pages', {
        state: {
          publishConfirm: { slug: data.slug, title: data.title },
        },
      })
    } catch (err) {
      // Nothing was saved: put the unsent fields back so they still are.
      pendingFields.current = { ...unsent, ...pendingFields.current }
      addToast({ message: err.message || 'Failed to publish page' })
      setPublishSaving(false)
    }
  }

  // ── Revert (unpublish) ────────────────────────────────────────────────────────

  async function handleRevertConfirm() {
    setRevertSaving(true)
    try {
      await save({ status: 'draft' })
      setStatus('draft')
      setDraftStatus('draft')
      setRevertDialog(false)
      setIsDirty(false)
      addToast({ message: 'Page reverted to a draft.' })
    } catch {
      setRevertSaving(false)
    }
  }

  // ── Update (published) ────────────────────────────────────────────────────────

  async function handleUpdate() {
    const savingIndicatorTimer = setTimeout(() => setUpdateSaving(true), 200)
    try {
      const data = await save({
        title,
        slug,
        content_html: contentHtml,
        meta_description: metaDescription,
        scrollable_nav_enabled: scrollableNavEnabled,
        page_width: pageWidth,
        font_family: fontFamily,
      })
      setIsDirty(false)
      addToast({
        message: 'Page updated',
        subtext: 'View on site',
        subtextHref: `/${data.slug}`,
      })
    } catch (err) {
      addToast({ message: err.message || 'Failed to update page' })
    } finally {
      clearTimeout(savingIndicatorTimer)
      setUpdateSaving(false)
    }
  }

  // ── Delete ───────────────────────────────────────────────────────────────────

  async function handleDelete() {
    setDeleting(true)
    const res = await fetch(`/api/admin/pages/${id}`, { method: 'DELETE', credentials: 'include' })
    if (!res.ok) {
      const data = await res.json().catch(() => ({}))
      addToast({ message: data.error || 'Failed to delete page' })
      setDeleting(false)
      return
    }
    navigate('/admin/pages', { state: { deleted: true } })
  }

  if (loading) return <div className="p-8 text-gray-400">Loading…</div>

  const wordCount = countWords(contentHtml)

  // ── Header status indicator ──────────────────────────────────────────────────

  function HeaderStatus() {
    if (status === 'published') {
      return (
        <a
          href={`/${page?.slug}`}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 text-xs text-gray-500 hover:text-gray-800 hover:font-semibold transition-all"
        >
          <span className="translate-y-[2px]">Published</span>
          <ExternalLink size={12} className="shrink-0" />
        </a>
      )
    }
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
        <Tooltip content={isContributor ? 'Editors must review and publish your page' : undefined}>
          <button
            onClick={isContributor ? undefined : () => setPublishDialog(true)}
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

    return (
      <>
        <button
          onClick={handleUpdate}
          disabled={!isDirty || updateSaving}
          className="rounded-md bg-white px-4 py-1.5 text-sm font-medium text-gray-800 hover:bg-gray-100 disabled:opacity-40 transition-colors"
        >
          {updateSaving ? 'Updating...' : 'Update'}
        </button>
        <Tooltip content={isContributor ? 'Only Editors and above can unpublish pages' : undefined}>
          <button
            onClick={isContributor ? undefined : () => setRevertDialog(true)}
            disabled={isContributor}
            className={`rounded-md bg-white px-4 py-1.5 text-sm font-medium transition-colors ${
              isContributor
                ? 'text-gray-400 opacity-50'
                : 'text-gray-600 hover:bg-gray-100'
            }`}
          >
            Unpublish
          </button>
        </Tooltip>
      </>
    )
  }

  // ── Mobile action menu (pencil icon → popover) ─────────────────────────────────

  function MobileActionsMenu() {
    const isContributor = admin?.role === 'contributor'

    return (
      <Popover
        trigger={
          <button
            className="rounded-md p-1.5 text-gray-400 hover:text-gray-700 hover:bg-gray-100 transition-colors"
            aria-label="Page actions"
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
                  if (isContributor) { addToast({ message: 'Contributors cannot publish pages.' }); return }
                  setPublishDialog(true)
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
                    if (isContributor) { addToast({ message: 'Contributors cannot unpublish pages.' }); return }
                    setRevertDialog(true)
                  }}
                  className={`w-full text-left px-3 py-2 text-sm transition-colors ${
                    isContributor ? 'text-gray-300' : 'text-gray-600 hover:bg-gray-50'
                  }`}
                >
                  Unpublish
                </button>
              </>
            )}
          </div>
        )}
      </Popover>
    )
  }

  // Mirrors SlugResolverPage.jsx's meta() title format for a published page:
  // "{title} - {site_title}", falling back to just the title if the site has
  // no site_title set.
  const tabTitle = siteConfig?.site_title ? `${title || 'Untitled'} - ${siteConfig.site_title}` : (title || 'Untitled')

  return (
    <div className="flex flex-col h-screen">
      {/* Header */}
      <div className="sticky top-0 z-[10000] flex items-center gap-3 px-5 py-3 bg-white border-b border-gray-200 shrink-0">
        <Link to="/admin/pages" onClick={handleBack} className="inline-flex items-center gap-1 text-sm text-gray-400 hover:text-gray-700 shrink-0">
          <ArrowLeft size={14} strokeWidth={1.5} />Pages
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
          <div className="relative bg-gray-100 border-b border-gray-200">
            <div className="absolute left-1 bottom-1 flex w-[220px] items-center gap-1.5 rounded-md bg-white py-1.5 pl-3 pr-2 shadow-sm">
              {siteConfig?.favicon_filename && !faviconFailed ? (
                <img
                  src={`/api/uploads/${siteConfig.favicon_filename}`}
                  alt=""
                  className="h-4 w-4 shrink-0 rounded-sm"
                  onError={() => setFaviconFailed(true)}
                />
              ) : (
                <Globe size={16} strokeWidth={1.5} className="shrink-0 text-gray-400" />
              )}
              <span
                className="relative top-[2px] min-w-0 flex-1 overflow-hidden whitespace-nowrap text-xs leading-none text-gray-800"
                style={{ maskImage: 'linear-gradient(to right, black calc(100% - 16px), transparent)', WebkitMaskImage: 'linear-gradient(to right, black calc(100% - 16px), transparent)' }}
              >
                {tabTitle}
              </span>
              <X size={13} strokeWidth={1.5} className="shrink-0 text-gray-400" />
            </div>
            <div className="max-w-3xl mx-auto px-6 pt-10 pb-6">
              <textarea
                ref={titleRef}
                rows={1}
                value={title}
                onChange={handleTitleChange}
                placeholder="Page title"
                className="w-full resize-none overflow-hidden text-[34px] lg:text-[42px] font-bold text-gray-500 outline-none border-none bg-transparent placeholder-gray-400 leading-[42.5px] lg:leading-[52.5px]"
                onKeyDown={e => {
                  if (e.key === 'Enter') {
                    e.preventDefault()
                    editorRef.current?.focusAtStart()
                  }
                }}
              />
            </div>
          </div>
          <div className="page-editor-content pt-10">
            <RichTextEditor
              ref={editorRef}
              key={page?.id}
              initialHtml={contentHtml}
              onChange={handleContentChange}
              placeholder=""
              narrowPreview={pageWidth === 'narrow'}
              fontFamily={fontFamily}
            />
          </div>
          <div style={{ height: '33vh' }} onClick={() => {
            editorRef.current?.focusAtEnd()
            requestAnimationFrame(() => {
              scrollContainerRef.current?.scrollTo({ top: scrollContainerRef.current.scrollHeight })
            })
          }} />
        </div>

        {/* Backdrop — mobile only, dismisses the overlay sidebar */}
        {panelOpen && (
          <div
            className="lg:hidden absolute inset-0 z-40 bg-black/20"
            onClick={() => setPanelOpen(false)}
          />
        )}

        {/* Settings sidebar — overlay on mobile, push on md+ */}
        <div className={`absolute lg:static inset-y-0 right-0 z-50 lg:z-auto shrink-0 overflow-hidden transition-all duration-200 ${panelOpen ? 'w-80' : 'w-0'}`}>
        <div className="w-80 h-full border-l border-gray-200 bg-gray-50 overflow-y-auto p-4 flex flex-col gap-4">
          <h3 className="text-xs font-semibold text-gray-500 uppercase tracking-wide">Page settings</h3>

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
              <span className="text-sm text-gray-400">—</span>
            )}
          </div>

          <Field label="Page URL">
            <SlugUrlField
              value={slug}
              onChange={handleSlugChange}
              onBlur={() => handleSidebarSave()}
              domain={siteConfig?.domain}
              className="text-xs"
            />
          </Field>

          <Field label="Meta description">
            <Textarea
              value={metaDescription}
              onChange={handleMetaChange}
              onBlur={() => handleSidebarSave()}
              rows={3}
              placeholder="SEO description…"
            />
          </Field>

          <Field label="Page width">
            <div className={toggleGroup}>
              <Tooltip content="Regular width">
                <button
                  type="button"
                  className={toggleButton(pageWidth === 'regular')}
                  onClick={() => { setPageWidth('regular'); markDirty(); handleSidebarSave({ page_width: 'regular' }) }}
                >
                  <RectangleHorizontal size={15} />
                </button>
              </Tooltip>
              <Tooltip content="Narrow width">
                <button
                  type="button"
                  className={toggleButton(pageWidth === 'narrow')}
                  onClick={() => { setPageWidth('narrow'); markDirty(); handleSidebarSave({ page_width: 'narrow' }) }}
                >
                  <RectangleVertical size={15} />
                </button>
              </Tooltip>
            </div>
          </Field>

          <Field label="Font family">
            <div className={toggleGroup}>
              <Tooltip content="Default">
                <button
                  type="button"
                  className={toggleButton(fontFamily === 'default')}
                  onClick={() => { setFontFamily('default'); markDirty(); handleSidebarSave({ font_family: 'default' }) }}
                >
                  <Type size={15} />
                </button>
              </Tooltip>
              <Tooltip content="Sans-serif">
                <button
                  type="button"
                  className={toggleButton(fontFamily === 'sans')}
                  onClick={() => { setFontFamily('sans'); markDirty(); handleSidebarSave({ font_family: 'sans' }) }}
                >
                  <BookA size={15} />
                </button>
              </Tooltip>
              <Tooltip content="Serif">
                <button
                  type="button"
                  className={toggleButton(fontFamily === 'serif')}
                  onClick={() => { setFontFamily('serif'); markDirty(); handleSidebarSave({ font_family: 'serif' }) }}
                >
                  <BookType size={15} />
                </button>
              </Tooltip>
            </div>
          </Field>

          <Toggle
            label="Scrollable header navigation"
            checked={scrollableNavEnabled}
            onChange={v => { setScrollableNavEnabled(v); markDirty(); handleSidebarSave({ scrollable_nav_enabled: v }) }}
          />

          {page && (
            <button
              onClick={() => setDeleteDialog(true)}
              className="w-full rounded-md border border-red-400 px-3 py-2 text-xs text-center text-red-500 hover:bg-red-50 transition-colors block"
            >
              Delete page
            </button>
          )}
        </div>
        </div>
      </div>

      {/* Dialogs */}
      {publishDialog && (
        <PublishDialog
          onClose={() => setPublishDialog(false)}
          onConfirm={handlePublishConfirm}
          saving={publishSaving}
        />
      )}

      {revertDialog && (
        <RevertDialog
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
          docsSectionName={page?.docs_section?.name}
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
