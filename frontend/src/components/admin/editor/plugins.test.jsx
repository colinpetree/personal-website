// @vitest-environment jsdom
//
// The text-selection toolbar's list buttons: clicking the active list type in
// an indented sub-list must lift just that sub-list up one level, not flatten
// the whole outer list (REMOVE_LIST_COMMAND's behaviour).
import { describe, expect, it } from 'vitest'
import { $createTextNode, $getRoot, createEditor } from 'lexical'
import { $createListItemNode, $createListNode, $isListItemNode, $isListNode, ListItemNode, ListNode } from '@lexical/list'
import { $liftSelectedSubLists } from './plugins'

// Compact picture of the root: a list is `bullet(...)` / `number(...)`, an
// item is its text, and a nested-list wrapper item is just its list.
function $shape(node = $getRoot()) {
  if ($isListNode(node)) return `${node.getListType()}(${node.getChildren().map(n => $shape(n)).join(',')})`
  if ($isListItemNode(node)) {
    const only = node.getChildren()
    return only.length === 1 && $isListNode(only[0]) ? $shape(only[0]) : node.getTextContent()
  }
  return node.getChildren().map(n => $shape(n)).join(' ')
}

// items: [text, indent] pairs, all in one top-level list of `type`; nested
// levels become `subType` lists. Returns the text nodes by text.
function $buildList(type, items, subType = type) {
  const list = $createListNode(type)
  $getRoot().append(list)
  const texts = {}
  for (const [text, indent] of items) {
    const t = $createTextNode(text)
    texts[text] = t
    const item = $createListItemNode().append(t)
    list.append(item)
    if (indent) item.setIndent(indent)
  }
  if (subType !== type) {
    list.getChildren().forEach(item => {
      const only = item.getChildren()
      if (only.length === 1 && $isListNode(only[0])) only[0].setListType(subType)
    })
  }
  return texts
}

function run(build, select) {
  const editor = createEditor({ namespace: 'test', nodes: [ListNode, ListItemNode], onError: e => { throw e } })
  let result
  editor.update(() => {
    const texts = build()
    select(texts)
    result = $liftSelectedSubLists()
  }, { discrete: true })
  return { result, shape: editor.getEditorState().read(() => $shape()) }
}

describe('$liftSelectedSubLists', () => {
  it('lifts a sub-list into the list around it', () => {
    const { result, shape } = run(
      () => $buildList('bullet', [['A', 0], ['B', 1], ['C', 1], ['D', 0]]),
      t => t.B.select(0, 1),
    )
    expect(result).toBe(true)
    expect(shape).toBe('bullet(A,B,C,D)')
  })

  it('lifted items take the outer list type', () => {
    const { shape } = run(
      () => $buildList('bullet', [['A', 0], ['B', 1], ['C', 0]], 'number'),
      t => t.B.select(0, 1),
    )
    expect(shape).toBe('bullet(A,B,C)')
  })

  it('moves a deeper sub-list up one level with its parent', () => {
    const { shape } = run(
      () => $buildList('bullet', [['A', 0], ['B', 1], ['C', 2], ['D', 0]]),
      t => { const s = t.B.select(0, 0); s.focus.set(t.C.getKey(), 1, 'text') },
    )
    expect(shape).toBe('bullet(A,B,bullet(C),D)')
  })

  it('leaves top-level lists alone so the caller removes them', () => {
    const { result, shape } = run(
      () => $buildList('bullet', [['A', 0], ['B', 1]]),
      t => t.A.select(0, 1),
    )
    expect(result).toBe(false)
    expect(shape).toBe('bullet(A,bullet(B))')
  })
})
