import { useState, useEffect, useRef } from 'react'
import { useNavigate, useLocation } from 'react-router'
import { ExternalLink, Pencil, X } from 'lucide-react'
import { PageShell } from '../../components/admin/AdminPage'
import { useToast } from '../../context/ToastContext'
import { useAdminAuth } from '../../context/AdminAuthContext'
import AdminListFilterBar from '../../components/admin/AdminListFilterBar'
import { Cell, DataTable, ListCard, ListRow, RowLink, TruncatedText } from '../../components/admin/ListTable'
import { useListView } from '../../lib/adminListView'
import { usableFilter, useSavedListState } from '../../lib/adminListState'
import {
  CREATED_SORT_OPTIONS,
  PUBLISHED_SORT_OPTIONS,
  UPDATED_SORT_OPTIONS,
  filterList,
  sortList,
} from '../../lib/adminListFilter'

const MONTHS = ['January','February','March','April','May','June','July','August','September','October','November','December']

function formatDate(iso) {
  if (!iso) return '-'
  return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
}

function formatDateTime(iso) {
  if (!iso) return '-'
  return new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' })
}

// "Nov 11, 2026 14:05" for the table's Created and Updated columns.
function formatDate24(iso) {
  if (!iso) return '-'
  const d = new Date(iso)
  const time = d.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
  return `${formatDate(iso)} ${time}`
}

const COLUMNS = [
  { label: 'Title' },
  { label: 'URL' },
  { label: 'Status' },
  { label: 'Published' },
  { label: 'Created' },
  { label: 'Updated' },
  { label: '', srLabel: 'Edit', className: 'w-px' },
]

// A scheduled post's publish time, or a published post's date. A draft isn't
// published even if it kept a publish_date from an earlier schedule.
function publishedText(post) {
  if (post.status === 'scheduled') return formatDateTime(post.publish_date)
  if (post.status === 'published') return formatDate(post.publish_date)
  return '-'
}

function formatScheduledTime(iso) {
  if (!iso) return ''
  const d = new Date(iso)
  const time = d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true })
  const date = d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
  return `to be published at ${time} on ${date}`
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

// `hoverDetail` shows the scheduled time beside the label on hover; the table
// leaves it off since it has a Published column (and it would widen the cell).
function StatusLabel({ post, hoverDetail = true }) {
  const [hovered, setHovered] = useState(false)

  if (post.status === 'scheduled') {
    if (!hoverDetail) return <span className="text-xs font-medium" style={{ color: '#30cf43' }}>Scheduled</span>
    return (
      <span
        className="text-xs font-medium cursor-default"
        style={{ color: '#30cf43' }}
        onMouseEnter={() => setHovered(true)}
        onMouseLeave={() => setHovered(false)}
      >
        Scheduled
        {hovered && post.publish_date && (
          <span className="text-gray-400 font-normal ml-1">{formatScheduledTime(post.publish_date)}</span>
        )}
      </span>
    )
  }
  if (post.status === 'published') {
    return <span className="text-xs font-medium" style={{ color: '#99a3ad' }}>Published</span>
  }
  return <span className="text-xs font-medium" style={{ color: '#fb2d8d' }}>Draft</span>
}

function PublishConfirmModal({ postTitle, slug, isScheduled, publishDate, onClose }) {
  return (
    <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50">
      <div className="bg-white rounded-xl shadow-lg w-full max-w-md p-6 flex flex-col gap-4">
        <div className="flex items-center justify-between">
          <h3 className="font-semibold text-gray-900">
            {isScheduled ? 'Post scheduled' : 'Post published'}
          </h3>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600"><X size={16} /></button>
        </div>

        <div className="flex flex-col gap-1">
          <p className="text-sm text-gray-800 font-medium">{postTitle}</p>
          {isScheduled ? (
            <p className="text-sm text-gray-500">
              Will be published on your site on {formatPublishDateTime(publishDate)}.
            </p>
          ) : (
            <p className="text-sm text-gray-500">Your post is now live on your site.</p>
          )}
        </div>

        <div className="flex items-center gap-3">
          <a
            href={`/${slug}`}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 text-sm text-blue-600 hover:underline"
          >
            View post <ExternalLink size={13} />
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

export default function AdminBlogPostsPage() {
  const [posts, setPosts] = useState([])
  const [loading, setLoading] = useState(true)
  const [creating, setCreating] = useState(false)
  const [publishConfirm, setPublishConfirm] = useState(null)
  const [view, setView] = useListView()
  const navigate = useNavigate()
  const location = useLocation()
  const { addToast } = useToast()
  const { admin } = useAdminAuth()
  const isContributor = admin?.role === 'contributor'
  // Contributors only ever see their own drafts, so publish-date sorts would
  // have nothing to act on.
  const sortOptions = [
    ...UPDATED_SORT_OPTIONS,
    ...CREATED_SORT_OPTIONS,
    ...(isContributor ? [] : PUBLISHED_SORT_OPTIONS),
  ]
  // Kept until cleared by hand, across opening a post and coming back, reloads and new tabs.
  const [filter, setFilter, sort, setSort] = useSavedListState('blog-posts', sortOptions.map(o => o.value))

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
      addToast({ message: 'Post deleted' })
      window.history.replaceState({}, '')
    }
  }, [])

  async function fetchPosts() {
    const res = await fetch('/api/admin/blog/posts', { credentials: 'include' })
    const data = await res.json()
    setPosts(data)
    setLoading(false)
  }

  useEffect(() => { fetchPosts() }, [])

  async function handleNew() {
    setCreating(true)
    const res = await fetch('/api/admin/blog/posts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ title: 'Untitled' }),
    })
    const post = await res.json()
    navigate(`/admin/blog/posts/${post.id}`)
  }

  if (loading) return <div className="p-8 text-gray-400">Loading…</div>

  // Contributors can't do anything with a published/scheduled post once
  // it's live or queued (can't edit, can't delete, see admin_blog.py),
  // so it's hidden here rather than shown as a dead-end row that just
  // bounces them back out of the editor (see AdminBlogEditorPage.jsx's
  // redirect-away-if-not-draft).
  const visiblePosts = isContributor ? posts.filter(p => p.author_id === admin.id && p.status === 'draft') : posts
  // Contributors only ever see their own drafts, so status filters would
  // have nothing to act on.
  const statuses = isContributor ? [] : ['published', 'scheduled', 'draft']
  // A remembered status this list doesn't offer (see usableFilter).
  const activeFilter = usableFilter(filter, { statuses })
  const shownPosts = sortList(filterList(visiblePosts, activeFilter), sort)

  return (
    <PageShell title="Blog Posts" wide={view === 'table'} medium>
      <div className="mb-6 -mt-2">
        <button
          onClick={handleNew}
          disabled={creating}
          className="rounded-md bg-gray-900 px-4 py-2 text-sm font-medium text-white hover:bg-gray-700 disabled:opacity-50 transition-colors"
        >
          {creating ? 'Creating…' : '+ New post'}
        </button>
      </div>

      {visiblePosts.length === 0 ? (
        <p className="text-gray-500 text-sm">No posts yet. Create your first post above.</p>
      ) : (
        <>
          <AdminListFilterBar
            filter={activeFilter}
            onChange={setFilter}
            sort={sort}
            onSortChange={setSort}
            view={view}
            onViewChange={setView}
            sortOptions={sortOptions}
            statuses={statuses}
            placeholder="Search posts by title or URL"
            noun="posts"
            shown={shownPosts.length}
            total={visiblePosts.length}
          />
          {shownPosts.length === 0 ? (
            <p className="text-gray-500 text-sm">No posts match these filters.</p>
          ) : view === 'table' ? (
            <DataTable columns={COLUMNS}>
              {shownPosts.map(post => {
                const [title, url, status, published, created, updated, edit] = COLUMNS
                return (
                  <ListRow key={post.id} to={`/admin/blog/posts/${post.id}`}>
                    <Cell column={title}>
                      <RowLink to={`/admin/blog/posts/${post.id}`}>
                        <TruncatedText text={post.title} className="max-w-xs font-medium text-gray-900" />
                      </RowLink>
                    </Cell>
                    <Cell column={url}>
                      <TruncatedText text={`/${post.slug}`} className="max-w-[14rem] text-gray-400" />
                    </Cell>
                    <Cell column={status}>
                      <StatusLabel post={post} hoverDetail={false} />
                    </Cell>
                    <Cell column={published} className="text-gray-600">{publishedText(post)}</Cell>
                    <Cell column={created} className="text-gray-600">{formatDate24(post.created_at)}</Cell>
                    <Cell column={updated} className="text-gray-600">{formatDate24(post.updated_at)}</Cell>
                    <Cell column={edit}>
                      <RowLink to={`/admin/blog/posts/${post.id}`} className="text-gray-400">
                        <Pencil size={14} aria-label="Edit" />
                      </RowLink>
                    </Cell>
                  </ListRow>
                )
              })}
            </DataTable>
          ) : (
            <div className="flex flex-col divide-y divide-gray-100 border border-gray-200 rounded-lg overflow-hidden">
              {shownPosts.map(post => (
                <ListCard
                  key={post.id}
                  to={`/admin/blog/posts/${post.id}`}
                  className="flex items-center gap-4 px-4 py-3 bg-white hover:bg-gray-50"
                >
                  <div className="flex-1 min-w-0">
                    <div className="flex flex-col sm:flex-row sm:items-baseline gap-0 sm:gap-2">
                      <RowLink to={`/admin/blog/posts/${post.id}`}>
                        <p className="text-sm font-medium text-gray-900 truncate">{post.title}</p>
                      </RowLink>
                      <p className="text-xs text-gray-400 shrink-0">/{post.slug}</p>
                    </div>
                    <p className="text-xs text-gray-400 mt-0.5 hidden sm:block">
                      Created {formatDate(post.created_at)} · Updated {formatDate(post.updated_at)}
                      {post.status !== 'draft' && post.publish_date
                        ? ` · ${post.status === 'scheduled' ? 'Scheduled' : 'Published'} ${formatDate(post.publish_date)}`
                        : ''}
                    </p>
                    <div className="mt-0.5">
                      <StatusLabel post={post} />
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
          postTitle={publishConfirm.title}
          slug={publishConfirm.slug}
          isScheduled={publishConfirm.isScheduled}
          publishDate={publishConfirm.publishDate}
          onClose={() => setPublishConfirm(null)}
        />
      )}
    </PageShell>
  )
}
