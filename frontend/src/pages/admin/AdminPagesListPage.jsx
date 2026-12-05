import { useState, useEffect, useRef } from 'react'
import { Link, useNavigate, useLocation } from 'react-router'
import { ExternalLink, Pencil, X } from 'lucide-react'
import { PageShell } from '../../components/admin/AdminPage'
import { useToast } from '../../context/ToastContext'
import { useAdminAuth } from '../../context/AdminAuthContext'
import { Tooltip } from '../../components/ui/Tooltip'
import AdminListFilterBar from '../../components/admin/AdminListFilterBar'
import { Cell, DataTable, ListCard, ListRow, RowLink, TruncatedText } from '../../components/admin/ListTable'
import { useListView } from '../../lib/adminListView'
import { usableFilter, useSavedListState } from '../../lib/adminListState'
import {
  CREATED_SORT_OPTIONS,
  UPDATED_SORT_OPTIONS,
  filterList,
  sortList,
} from '../../lib/adminListFilter'

function formatDate(iso) {
  if (!iso) return '-'
  return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
}

// "Nov 11, 2026 14:05" for the table's Created and Updated columns.
function formatDate24(iso) {
  if (!iso) return '-'
  const d = new Date(iso)
  const time = d.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
  return `${formatDate(iso)} ${time}`
}

const SORT_OPTIONS = [...UPDATED_SORT_OPTIONS, ...CREATED_SORT_OPTIONS]

const COLUMNS = [
  { label: 'Title' },
  { label: 'URL' },
  { label: 'Status' },
  { label: 'Docs Section' },
  { label: 'Created' },
  { label: 'Updated' },
  { label: '', srLabel: 'Edit', className: 'w-px' },
]

function StatusLabel({ page }) {
  if (page.status === 'published') {
    return <span className="text-xs font-medium" style={{ color: '#99a3ad' }}>Published</span>
  }
  return <span className="text-xs font-medium" style={{ color: '#fb2d8d' }}>Draft</span>
}

function PublishConfirmModal({ pageTitle, slug, onClose }) {
  return (
    <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50">
      <div className="bg-white rounded-xl shadow-lg w-full max-w-md p-6 flex flex-col gap-4">
        <div className="flex items-center justify-between">
          <h3 className="font-semibold text-gray-900">Page published</h3>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600"><X size={16} /></button>
        </div>

        <div className="flex flex-col gap-1">
          <p className="text-sm text-gray-800 font-medium">{pageTitle}</p>
          <p className="text-sm text-gray-500">Your page is now live on your site.</p>
        </div>

        <div className="flex items-center gap-3">
          <a
            href={`/${slug}`}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 text-sm text-blue-600 hover:underline"
          >
            View page <ExternalLink size={13} />
          </a>
          <button
            onClick={onClose}
            className="ml-auto rounded-md bg-gray-900 px-4 py-2 text-sm font-medium text-white hover:bg-gray-700 transition-colors"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  )
}

export default function AdminPagesListPage() {
  const [pages, setPages] = useState([])
  const [loading, setLoading] = useState(true)
  const [creating, setCreating] = useState(false)
  const [publishConfirm, setPublishConfirm] = useState(null)
  // Kept until cleared by hand, across opening a page and coming back, reloads and new tabs.
  const [filter, setFilter, sort, setSort] = useSavedListState('pages', SORT_OPTIONS.map(o => o.value))
  const [view, setView] = useListView()
  const navigate = useNavigate()
  const location = useLocation()
  const { addToast } = useToast()
  const { admin } = useAdminAuth()

  // Ref guard, not just an empty dep array: React StrictMode double-invokes
  // effects once in dev (mount, cleanup, mount again) against this same
  // component instance, so without this the toast/modal below fires twice
  // for a single delete/publish (the ref persists across that double-invoke,
  // this flag doesn't).
  const processedNavState = useRef(false)

  useEffect(() => {
    if (processedNavState.current) return
    processedNavState.current = true
    if (location.state?.publishConfirm) {
      setPublishConfirm(location.state.publishConfirm)
      window.history.replaceState({}, '')
    }
    if (location.state?.deleted) {
      addToast({ message: 'Page deleted' })
      window.history.replaceState({}, '')
    }
  }, [])

  async function fetchPages() {
    const res = await fetch('/api/admin/pages', { credentials: 'include' })
    const data = await res.json()
    setPages(data)
    setLoading(false)
  }

  useEffect(() => { fetchPages() }, [])

  async function handleNew() {
    setCreating(true)
    const res = await fetch('/api/admin/pages', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ title: 'Untitled' }),
    })
    const page = await res.json()
    navigate(`/admin/pages/${page.id}`)
  }

  if (loading) return <div className="p-8 text-gray-400">Loading…</div>

  const isContributor = admin?.role === 'contributor'
  // Contributors can't do anything with a published page once it's live
  // (can't edit, can't delete, see admin_pages.py), so it's hidden here
  // rather than shown as a dead-end row that just bounces them back out of
  // the editor (see AdminPageEditorPage.jsx's redirect-away-if-not-draft).
  const visiblePages = isContributor ? pages.filter(p => p.author_id === admin.id && p.status === 'draft') : pages
  // The Docs section choices come from the pages themselves (the sections
  // endpoint is editor+), so a section with no pages in this list isn't
  // offered. With no pages in any section the filter is left out entirely.
  const docsSections = [
    ...new Map(visiblePages.filter(p => p.docs_section).map(p => [p.docs_section.id, p.docs_section])).values(),
  ].sort((a, b) => a.name.localeCompare(b.name))
  // Contributors only ever see their own drafts, so a status filter would
  // have nothing to act on.
  const statuses = isContributor ? [] : ['published', 'draft']
  // A remembered status or Docs section this list doesn't offer (see usableFilter).
  const activeFilter = usableFilter(filter, { statuses, docsSections: docsSections.length ? docsSections : undefined })
  const shownPages = sortList(filterList(visiblePages, activeFilter), sort)

  return (
    <PageShell title="Pages" wide={view === 'table'} medium>
      <div className="mb-6 -mt-2">
        <button
          onClick={handleNew}
          disabled={creating}
          className="rounded-md bg-gray-900 px-4 py-2 text-sm font-medium text-white hover:bg-gray-700 disabled:opacity-50 transition-colors"
        >
          {creating ? 'Creating…' : '+ New page'}
        </button>
      </div>

      {visiblePages.length === 0 ? (
        <p className="text-gray-500 text-sm">No pages yet. Create your first page above.</p>
      ) : (
        <>
          <AdminListFilterBar
            filter={activeFilter}
            onChange={setFilter}
            sort={sort}
            onSortChange={setSort}
            view={view}
            onViewChange={setView}
            sortOptions={SORT_OPTIONS}
            statuses={statuses}
            docsSections={docsSections.length ? docsSections : undefined}
            placeholder="Search pages by title or URL"
            noun="pages"
            shown={shownPages.length}
            total={visiblePages.length}
          />
          {shownPages.length === 0 ? (
            <p className="text-gray-500 text-sm">No pages match these filters.</p>
          ) : view === 'table' ? (
            <DataTable columns={COLUMNS}>
              {shownPages.map(page => {
                const [title, url, status, docs, created, updated, edit] = COLUMNS
                return (
                  <ListRow key={page.id} to={`/admin/pages/${page.id}`}>
                    <Cell column={title}>
                      <RowLink to={`/admin/pages/${page.id}`}>
                        <TruncatedText text={page.title} className="max-w-xs font-medium text-gray-900" />
                      </RowLink>
                    </Cell>
                    <Cell column={url}>
                      <TruncatedText text={`/${page.slug}`} className="max-w-[14rem] text-gray-400" />
                    </Cell>
                    <Cell column={status}>
                      <StatusLabel page={page} />
                    </Cell>
                    <Cell column={docs}>
                      {!page.docs_section ? (
                        <span className="text-gray-400">-</span>
                      ) : isContributor ? (
                        // Contributors can't open Docs sections (editor+, see admin_docs.py).
                        <TruncatedText text={page.docs_section.name} className="max-w-[12rem] text-gray-600" />
                      ) : (
                        <Tooltip content="Open Docs section">
                          <Link
                            to={`/admin/docs/${page.docs_section.id}`}
                            className="block w-fit max-w-[12rem] truncate rounded-full bg-blue-50 px-2 py-px text-[11px] font-medium text-blue-600 hover:bg-blue-100 transition-colors"
                          >
                            {page.docs_section.name}
                          </Link>
                        </Tooltip>
                      )}
                    </Cell>
                    <Cell column={created} className="text-gray-600">{formatDate24(page.created_at)}</Cell>
                    <Cell column={updated} className="text-gray-600">{formatDate24(page.updated_at)}</Cell>
                    <Cell column={edit}>
                      <RowLink to={`/admin/pages/${page.id}`} className="text-gray-400">
                        <Pencil size={14} aria-label="Edit" />
                      </RowLink>
                    </Cell>
                  </ListRow>
                )
              })}
            </DataTable>
          ) : (
            <div className="flex flex-col divide-y divide-gray-100 border border-gray-200 rounded-lg overflow-hidden">
              {shownPages.map(page => (
                <ListCard
                  key={page.id}
                  to={`/admin/pages/${page.id}`}
                  className="flex items-center gap-4 px-4 py-3 bg-white hover:bg-gray-50"
                >
                  <div className="flex-1 min-w-0">
                    <div className="flex flex-col sm:flex-row sm:items-baseline gap-0 sm:gap-2">
                      <RowLink to={`/admin/pages/${page.id}`}>
                        <p className="text-sm font-medium text-gray-900 truncate">{page.title}</p>
                      </RowLink>
                      <p className="text-xs text-gray-400 shrink-0">/{page.slug}</p>
                      {page.docs_section && (
                        <Tooltip content={`Docs Section: ${page.docs_section.name}`}>
                          {/* Contributors can't open Docs sections (editor+, see
                              admin_docs.py), so for them the badge stays plain text. */}
                          {isContributor ? (
                            <span className="self-start sm:self-auto shrink-0 rounded-full bg-blue-50 px-2 py-px text-[11px] font-medium text-blue-600">Docs</span>
                          ) : (
                            // A link of its own, so the row's click (the page editor)
                            // leaves it alone (see ListCard).
                            <Link
                              to={`/admin/docs/${page.docs_section.id}`}
                              className="self-start sm:self-auto shrink-0 rounded-full bg-blue-50 px-2 py-px text-[11px] font-medium text-blue-600 hover:bg-blue-100 transition-colors"
                            >
                              Docs
                            </Link>
                          )}
                        </Tooltip>
                      )}
                    </div>
                    <p className="text-xs text-gray-400 mt-0.5 hidden sm:block">
                      Created {formatDate(page.created_at)} · Updated {formatDate(page.updated_at)}
                    </p>
                    <div className="mt-0.5">
                      <StatusLabel page={page} />
                    </div>
                  </div>
                  <Pencil size={14} className="shrink-0 text-gray-400" />
                </ListCard>
              ))}
            </div>
          )}
        </>
      )}

      {publishConfirm && (
        <PublishConfirmModal
          pageTitle={publishConfirm.title}
          slug={publishConfirm.slug}
          onClose={() => setPublishConfirm(null)}
        />
      )}
    </PageShell>
  )
}
