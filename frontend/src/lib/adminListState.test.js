import { describe, expect, it } from 'vitest'
import { DEFAULT_LIST_SORT, DOCS_FILTER_NONE, EMPTY_LIST_FILTER } from './adminListFilter'
import { parseSavedFilter, parseSavedSort, usableFilter } from './adminListState'

describe('parseSavedFilter', () => {
  it('falls back to the empty filter for anything that is not an object', () => {
    for (const saved of [undefined, null, 'docs', 3, ['a']]) {
      expect(parseSavedFilter(saved)).toEqual(EMPTY_LIST_FILTER)
    }
  })

  it('keeps known string fields and drops or fills in the rest', () => {
    expect(parseSavedFilter({ docs: '7', status: 'draft', extra: 'x' })).toEqual({ query: '', status: 'draft', docs: '7' })
    expect(parseSavedFilter({ query: 5, docs: 'none' })).toEqual({ query: '', status: '', docs: 'none' })
  })
})

describe('parseSavedSort', () => {
  it('keeps a sort the list offers and falls back to the default otherwise', () => {
    expect(parseSavedSort('created-asc', ['updated-desc', 'created-asc'])).toBe('created-asc')
    expect(parseSavedSort('published-desc', ['updated-desc', 'created-asc'])).toBe(DEFAULT_LIST_SORT)
    expect(parseSavedSort(undefined, ['updated-desc'])).toBe(DEFAULT_LIST_SORT)
  })
})

describe('usableFilter', () => {
  const sections = [{ id: 7, name: 'Guide' }]
  const saved = { query: 'intro', status: 'published', docs: '7' }

  it('returns the filter unchanged when the list offers every choice in it', () => {
    expect(usableFilter(saved, { statuses: ['published', 'draft'], docsSections: sections })).toBe(saved)
    expect(usableFilter(EMPTY_LIST_FILTER, { statuses: [] })).toBe(EMPTY_LIST_FILTER)
  })

  it('drops a status the list does not offer (a contributor has no Status picker)', () => {
    expect(usableFilter(saved, { statuses: [], docsSections: sections })).toEqual({ query: 'intro', status: '', docs: '7' })
  })

  it('drops a Docs section that is gone, or any Docs choice with no Docs picker', () => {
    expect(usableFilter(saved, { statuses: ['published'], docsSections: [{ id: 8, name: 'Other' }] }).docs).toBe('')
    expect(usableFilter(saved, { statuses: ['published'] }).docs).toBe('')
    expect(usableFilter({ ...saved, docs: DOCS_FILTER_NONE }, { statuses: ['published'] }).docs).toBe('')
    expect(usableFilter({ ...saved, docs: DOCS_FILTER_NONE }, { statuses: ['published'], docsSections: sections }).docs).toBe(DOCS_FILTER_NONE)
  })
})
