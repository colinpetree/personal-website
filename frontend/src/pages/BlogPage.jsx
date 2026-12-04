import { useState, useEffect, useRef } from 'react'
import { Link, useLoaderData } from 'react-router'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useSiteConfig } from '../hooks/useSiteConfig'
import { useTrackPageView } from '../hooks/useTrackPageView'
import { buildMeta, siteFallbackImage, notFoundMeta, isNavEnabled, domFallbackTitle, domFallbackMetaContent, domFallbackMeta } from '../utils/meta'
import { apiUrl, fetchSiteConfig, getCachedSiteConfig } from '../lib/apiFetch'
import CategoryFilterBar from '../components/CategoryFilterBar'
import CodeBlockCopyToast from '../components/CodeBlockCopyToast'
import GalleryLightboxController from '../components/GalleryLightboxController'
import HeaderImageLqip from '../components/HeaderImageLqip'
import ContentLqip from '../components/ContentLqip'
import FullscreenHeaderNav from '../components/FullscreenHeaderNav'
import NotFoundPage from './NotFoundPage'
import { scaleContentHtml } from '../lib/scaleContentHtml'

function BlogListSkeleton() {
  return (
    <div className="flex flex-col divide-y divide-gray-200 animate-pulse">
      {Array.from({ length: 3 }).map((_, i) => (
        <div key={i} className="flex flex-col sm:flex-row gap-4 sm:gap-6 py-6 first:pt-0">
          <div className="shrink-0 w-full h-48 sm:w-28 sm:h-20 bg-gray-100 rounded-lg order-1 sm:order-2" />
          <div className="flex-1 min-w-0 flex flex-col gap-2 py-1 order-2 sm:order-1">
            <div className="h-5 bg-gray-100 rounded w-3/4" />
            <div className="h-3 bg-gray-100 rounded w-full" />
            <div className="h-3 bg-gray-100 rounded w-5/6" />
            <div className="h-3 bg-gray-100 rounded w-24 mt-1" />
          </div>
        </div>
      ))}
    </div>
  )
}

// fetchSiteConfig() runs alongside the post fetch purely to populate
// getCachedSiteConfig()'s cache in time for meta() below (see its usage
// there for why), its resolved value isn't otherwise part of this route's
// own data (the component reads config from context, not this).
async function fetchFirstPage() {
  const [postsRes, categoriesRes] = await Promise.all([
    fetch(apiUrl('/api/blog?page=1&per_page=10')),
    fetch(apiUrl('/api/blog/categories')),
    fetchSiteConfig(),
  ])
  const posts = postsRes.ok ? await postsRes.json() : { posts: [], total: 0, page: 1, pages: 1 }
  posts.categories = categoriesRes.ok ? await categoriesRes.json() : []
  return posts
}

// Prerendered at build time, page 1 only, pagination beyond that stays a
// plain client-side fetch (see the effect below), matching the prerender
// scope in react-router.config.ts.
export async function loader() {
  return fetchFirstPage()
}

// Required in addition to loader, under ssr:false, loader only runs for
// prerendered paths (no server exists to run it otherwise, and no .data
// file exists for an unprerendered route). clientLoader.hydrate=true makes
// this run in-browser on the very first hard load too, covering both the
// generic/no-prerendering build profile and any content published after
// the last prerender build.
export async function clientLoader() {
  return fetchFirstPage()
}
clientLoader.hydrate = true

// data.config would be the natural source here, but this route's component
// also calls useLoaderData(), confirmed that combination makes meta()'s
// `data` param unreliable at prerender time (see getCachedSiteConfig in
// apiFetch.js). Read the synchronous cache instead.
//
// getCachedSiteConfig() can legitimately return null here on the CLIENT even
// after the prerender-time fix in react-router.config.ts: react-router calls
// this route's meta() synchronously on the very first hydrate pass BEFORE
// clientLoader.hydrate's own fetchSiteConfig() call has resolved (confirmed
// by direct instrumentation, the same race, just client-side too).
// hydrateRoot(document, ...) hydrates the whole document with no per-field
// isolation, so ANY value that differs between this null-config pass and the
// already-resolved server output (title/site info always resolved by
// prerender time) throws hydration for the entire page, even a plain text
// mismatch on an otherwise-matching tag, not just a missing/extra one
// (confirmed empirically: fixing only the STRUCTURE, e.g. always including
// `title` with a hardcoded placeholder, still failed with "Text content did
// not match. Server: 'Blog - John Smith' Client: 'Blog'"). Falling back to
// domFallbackTitle()/domFallbackMetaContent() instead of a placeholder reads
// whatever the browser's own parser already put in the DOM from the
// server's HTML, guaranteed to equal the server's exact value with zero
// network wait, not just a same-shaped guess.
// Tells Navbar what this page renders first (see Navbar.jsx's
// useRouteNavOverlay). Must match the render gate below: enabled, then
// blog_text.
export const handle = {
  navOverlayHtml: ({ config }) => (isNavEnabled(config, 'blog') ? config?.blog_text || null : null),
}

export function meta() {
  const config = getCachedSiteConfig()
  // No config yet: copy the prerendered head as-is. isNavEnabled(null)
  // reads as enabled, which mismatched a prerendered disabled-blog 404.
  if (!config) return domFallbackMeta()
  if (!isNavEnabled(config, 'blog')) return notFoundMeta(config)
  const title = config?.site_title
    ? `${config.blog_page_name ?? 'Blog'} - ${config.site_title}`
    : domFallbackTitle()
  const description = config?.blog_meta_description ?? (config ? undefined : domFallbackMetaContent('meta[name="description"]'))
  const image = siteFallbackImage(config) ?? (config ? null : domFallbackMetaContent('meta[property="og:image"]'))
  return buildMeta({ title, description, image })
}

// No HydrateFallback here on purpose: with clientLoader.hydrate = true it
// would replace this route's prerendered content in the static HTML (see the
// note in root.jsx).

export default function BlogPage() {
  const { config } = useSiteConfig()
  const initialData = useLoaderData()
  const [data, setData] = useState(initialData)
  const [loading, setLoading] = useState(false)
  const [page, setPage] = useState(1)
  const [activeCategory, setActiveCategory] = useState(null)
  const isFirstRender = useRef(true)
  const contentRef = useRef(null)
  const enabled = isNavEnabled(config, 'blog')
  useTrackPageView('page', enabled ? 'blog' : null)

  // Same fix as BlogPostPage.jsx: `data` is only seeded from useLoaderData()
  // on first mount via useState(initialData), if this route's loader ever
  // reruns while the component stays mounted (a future revalidation; this
  // route has no dynamic param so it can't happen via navigation the way
  // BlogPostPage's slug change can), the fresh page-1 data would otherwise
  // be silently ignored. Also resets to page 1, since the loader always
  // fetches page 1 only, staying on a later page after a resync would show
  // page-1 posts under a "Page 2 of N" pager.
  useEffect(() => {
    setData(initialData)
    setPage(1)
    setActiveCategory(null)
  }, [initialData])

  useEffect(() => {
    // Page 1 (with no category filter) already came from the loader, only
    // fetch client-side when the user navigates to another page or selects
    // a category, either of which lands here since both are effect deps.
    if (isFirstRender.current) {
      isFirstRender.current = false
      return
    }
    setLoading(true)
    const controller = new AbortController()
    const params = new URLSearchParams({ page, per_page: 10 })
    if (activeCategory) params.set('category', activeCategory)
    fetch(`/api/blog?${params}`, { signal: controller.signal })
      .then(r => r.json())
      .then(d => { setData(prev => ({ ...d, categories: prev.categories })); setLoading(false) })
      .catch(err => { if (err.name !== 'AbortError') setLoading(false) })
    // Aborts a still-in-flight request if page/activeCategory changes again
    // before it resolves, without this, two overlapping requests (e.g. a
    // page click immediately followed by a category click) could resolve out
    // of order and leave stale posts on screen.
    return () => controller.abort()
  }, [page, activeCategory])

  function handleCategorySelect(slug) {
    setActiveCategory(slug)
    setPage(1)
  }

  function formatDate(iso) {
    if (!iso) return ''
    return new Date(iso).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })
  }

  if (!enabled) return <NotFoundPage />

  return (
    <main className="max-w-2xl mx-auto px-6 pt-10 pb-16">
      {config?.blog_text && (
        <div
          ref={contentRef}
          className={`prose prose-gray max-w-none blog-content page-header-content ${config?.blog_font_family === 'sans' ? 'font-sans' : 'font-serif'} ${data?.categories?.length > 0 ? 'mb-6' : 'mb-10'}`}
          data-font-family={config?.blog_font_family || 'default'}
          dangerouslySetInnerHTML={{ __html: scaleContentHtml(config.blog_text) }}
        />
      )}
      <CodeBlockCopyToast containerRef={contentRef} contentKey={config?.blog_text} />
      <GalleryLightboxController containerRef={contentRef} contentKey={config?.blog_text} />
      <HeaderImageLqip containerRef={contentRef} contentKey={config?.blog_text} />
      <ContentLqip containerRef={contentRef} contentKey={config?.blog_text} />
      <FullscreenHeaderNav containerRef={contentRef} contentKey={config?.blog_text} />
      {data?.categories?.length > 0 && (
        <CategoryFilterBar
          categories={data.categories}
          activeSlug={activeCategory}
          onSelect={handleCategorySelect}
        />
      )}

      {loading && <BlogListSkeleton />}

      {!loading && data?.posts?.length === 0 && (
        <p className="text-gray-500">
          {activeCategory ? 'No posts in this category yet.' : 'No posts published yet.'}
        </p>
      )}

      {!loading && data?.posts?.length > 0 && (
        <>
          <div className="flex flex-col divide-y divide-gray-200">
            {data.posts.map(post => (
              <article key={post.id} className="flex flex-row gap-4 sm:gap-6 py-6 first:pt-0">
                <div className="flex-1 min-w-0">
                  <Link to={activeCategory ? `/${post.slug}?category=${activeCategory}` : `/${post.slug}`}>
                    <h2 className="text-xl lg:text-2xl font-bold text-gray-900 hover:text-gray-600 transition-colors mb-2 leading-[1.5rem] lg:leading-[1.875rem] line-clamp-2">
                      {post.title}
                    </h2>
                  </Link>
                  {post.excerpt && (
                    <p className="text-gray-500 text-base leading-[1.25rem] mb-2 line-clamp-2">
                      {post.excerpt}
                    </p>
                  )}
                  <p className="text-xs text-gray-600">
                    {formatDate(post.publish_date || post.created_at)}
                  </p>
                </div>
                {post.list_thumbnail_filename && (
                  <Link to={activeCategory ? `/${post.slug}?category=${activeCategory}` : `/${post.slug}`} className="shrink-0 w-24 sm:w-36">
                    <img
                      src={`/api/uploads/${post.list_thumbnail_filename}`}
                      alt={post.title}
                      className="w-full aspect-square sm:aspect-[7/5] object-cover rounded thumb-shadow"
                    />
                  </Link>
                )}
              </article>
            ))}
          </div>

          {/* Pagination */}
          {data.pages > 1 && (
            <div className="flex items-center justify-center gap-4 mt-12">
              <button
                onClick={() => setPage(p => p - 1)}
                disabled={page === 1}
                className="inline-flex items-center gap-1.5 pl-2 pr-4 py-2 rounded-md border border-gray-300 text-sm text-gray-600 hover:bg-gray-50 disabled:opacity-40 transition-colors"
              >
                <ChevronLeft size={15} strokeWidth={1.5} />Previous
              </button>
              <span className="text-sm text-gray-500">Page {page} of {data.pages}</span>
              <button
                onClick={() => setPage(p => p + 1)}
                disabled={page >= data.pages}
                className="inline-flex items-center gap-1.5 pl-4 pr-2 py-2 rounded-md border border-gray-300 text-sm text-gray-600 hover:bg-gray-50 disabled:opacity-40 transition-colors"
              >
                Next<ChevronRight size={15} strokeWidth={1.5} />
              </button>
            </div>
          )}
        </>
      )}
    </main>
  )
}
