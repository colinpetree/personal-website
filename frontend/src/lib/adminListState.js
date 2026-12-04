import { useState } from 'react'
import { DEFAULT_LIST_SORT, DOCS_FILTER_NONE, EMPTY_LIST_FILTER } from './adminListFilter'

// Remembers an admin list's search, filters and sort per browser in
// localStorage, so they stay put through opening an item, coming back, a
// reload or a new tab until they're cleared by hand ("Clear filters", the
// search box's X, or picking "All"). Each list has its own `name` (e.g.
// 'pages'), so a Pages filter doesn't carry over to Blog Posts. Unlike the
// table/list view (lib/adminListView.js) these are read once when the list
// opens, not kept in step with other tabs while it's open. localStorage can be
// missing or throw (private window, blocked site data), so every access is
// guarded and the defaults apply.

function readJSON(key) {
  try {
    const raw = localStorage.getItem(key)
    return raw == null ? undefined : JSON.parse(raw)
  } catch {
    return undefined
  }
}

function writeJSON(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {
    // Storage unavailable: the choice still applies until the list closes.
  }
}

// A saved filter, or the empty one if it's missing or not the right shape.
// Unknown keys are dropped and missing ones filled in, so an older saved
// filter still works after a new field is added.
export function parseSavedFilter(saved) {
  if (!saved || typeof saved !== 'object' || Array.isArray(saved)) return EMPTY_LIST_FILTER
  const filter = { ...EMPTY_LIST_FILTER }
  for (const key of Object.keys(EMPTY_LIST_FILTER)) {
    if (typeof saved[key] === 'string') filter[key] = saved[key]
  }
  return filter
}

// A saved sort, or the default if it isn't one of `allowed` (sort values).
export function parseSavedSort(saved, allowed) {
  return allowed.includes(saved) ? saved : DEFAULT_LIST_SORT
}

// The part of a saved filter this list can act on right now. The saved filter
// belongs to the browser, not the person signed in, and the list's choices
// change: a contributor gets no Status picker, and a Docs section can be
// deleted or emptied. A choice the list doesn't offer is dropped (and left
// unsaved until the filter next changes) instead of hiding items behind a
// picker that isn't on screen. `statuses` are the status values offered;
// `docsSections` ({id} list) the Docs sections offered, or undefined for no
// Docs picker. Returns `filter` itself when nothing is dropped.
export function usableFilter(filter, { statuses, docsSections }) {
  let usable = filter
  if (usable.status && !statuses.includes(usable.status)) usable = { ...usable, status: '' }
  if (usable.docs) {
    const offered =
      docsSections?.length > 0 &&
      (usable.docs === DOCS_FILTER_NONE || docsSections.some(s => String(s.id) === usable.docs))
    if (!offered) usable = { ...usable, docs: '' }
  }
  return usable
}

// [filter, setFilter, sort, setSort] for the list called `name`.
// `sortValues` lists the sorts this list offers; a saved sort not among them
// (e.g. a publish-date sort for a contributor) falls back to the default.
export function useSavedListState(name, sortValues) {
  const filterKey = `admin.${name}.list-filter`
  const sortKey = `admin.${name}.list-sort`
  const [filter, setFilterState] = useState(() => parseSavedFilter(readJSON(filterKey)))
  const [savedSort, setSortState] = useState(() => readJSON(sortKey))
  const sort = parseSavedSort(savedSort, sortValues)

  const setFilter = next => {
    setFilterState(next)
    writeJSON(filterKey, next)
  }
  const setSort = next => {
    setSortState(next)
    writeJSON(sortKey, next)
  }
  return [filter, setFilter, sort, setSort]
}
