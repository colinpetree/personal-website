import { useEffect, useRef } from 'react'
import { Link, useNavigate } from 'react-router'
import { Tooltip } from '../ui/Tooltip'

// The table view of the admin Blog Posts and Pages lists. Modeled on
// lit-review's components/ListTable.jsx.

// Resting the pointer this close (px) to the table's left or right edge scrolls it that way, once
// it has stayed there EDGE_DWELL_MS (so passing through, or reaching for the first column, does
// not), at up to EDGE_MAX_SPEED px per frame (reached right at the edge).
const EDGE_ZONE = 48
const EDGE_DWELL_MS = 350
const EDGE_MAX_SPEED = 8

// Scrolls `boxRef` sideways while the pointer rests near its left or right edge over the table
// (`tableRef`), for a mouse with no sideways wheel. Nothing is drawn. Stops at either end.
function useEdgeScroll(boxRef, tableRef) {
  const speed = useRef(0)
  const frame = useRef(0)
  const dwell = useRef(0)

  const step = () => {
    const box = boxRef.current
    if (!box || !speed.current) {
      frame.current = 0
      return
    }
    const before = box.scrollLeft
    box.scrollLeft += speed.current
    frame.current = box.scrollLeft === before ? 0 : requestAnimationFrame(step)
  }

  const stop = () => {
    speed.current = 0
    clearTimeout(dwell.current)
    dwell.current = 0
    cancelAnimationFrame(frame.current)
    frame.current = 0
  }

  useEffect(() => stop, [])

  const onMouseMove = e => {
    const box = boxRef.current
    const table = tableRef.current
    if (!box || !table || box.scrollWidth <= box.clientWidth) return stop()
    const area = box.getBoundingClientRect()
    const rows = table.getBoundingClientRect()
    if (e.clientY < rows.top || e.clientY > rows.bottom) return stop()
    const fromLeft = e.clientX - area.left
    const fromRight = area.right - e.clientX
    let next = 0
    if (fromRight < EDGE_ZONE && box.scrollLeft + box.clientWidth < box.scrollWidth - 1) {
      next = Math.ceil(EDGE_MAX_SPEED * (1 - Math.max(fromRight, 0) / EDGE_ZONE))
    } else if (fromLeft < EDGE_ZONE && box.scrollLeft > 0) {
      next = -Math.ceil(EDGE_MAX_SPEED * (1 - Math.max(fromLeft, 0) / EDGE_ZONE))
    }
    if (!next) return stop()
    const waiting = !frame.current && !dwell.current
    speed.current = next
    if (waiting) {
      dwell.current = setTimeout(() => {
        dwell.current = 0
        if (speed.current) frame.current = requestAnimationFrame(step)
      }, EDGE_DWELL_MS)
    }
  }

  return { onMouseMove, onMouseLeave: stop }
}

// `columns` is `[{ label, className }]`; `className` is applied to the header and every cell of
// that column. A column with no label gets a screen-reader-only `srLabel` instead. Every column
// stays on one line per row; a table wider than the page scrolls sideways (wheel, arrow keys once
// focused, or resting the pointer near either edge). Long text is cut with an ellipsis
// (TruncatedText shows the whole of it in a tooltip).
export function DataTable({ columns, children }) {
  const boxRef = useRef(null)
  const tableRef = useRef(null)
  const edgeScroll = useEdgeScroll(boxRef, tableRef)

  return (
    // Focusable, so the arrow keys scroll it sideways too. The bottom padding keeps the scrollbar
    // a little below the table (and its shadow unclipped) instead of against its rounded corners.
    <div
      ref={boxRef}
      {...edgeScroll}
      tabIndex={0}
      aria-label="Table, scrolls sideways"
      className="table-scroll overflow-x-auto rounded-lg pb-2 focus:outline-none"
    >
      <table
        ref={tableRef}
        className="w-max min-w-full whitespace-nowrap border-separate border-spacing-0 rounded-lg border border-gray-200 bg-white text-left shadow-sm [&_tbody_tr:last-child_td:first-child]:rounded-bl-[7px] [&_tbody_tr:last-child_td:last-child]:rounded-br-[7px]"
      >
        <thead>
          <tr>
            {columns.map((c, i) => (
              <th
                key={c.label || i}
                scope="col"
                className={`px-3 py-2.5 text-xs font-medium uppercase tracking-wide text-gray-500 ${c.className ?? ''}`}
              >
                {c.label ? c.label : <span className="sr-only">{c.srLabel}</span>}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  )
}

function openInNewTab(to) {
  window.open(to, '_blank', 'noopener')
}

// Click handlers for a row or card that opens `to` but can't be one <a> (it holds links and
// buttons of its own). A plain click opens `to` here; a middle click or Ctrl/Cmd+click opens it in
// a new tab, the way a link does. Clicks on a link or button inside are left to that element. Put
// a real <RowLink> on the row's title too, so right-click "Open in new tab" works.
export function useRowLink(to) {
  const navigate = useNavigate()
  const onInner = e => Boolean(e.target.closest('a, button'))
  return {
    onClick: e => {
      if (onInner(e)) return
      if (e.ctrlKey || e.metaKey) openInNewTab(to)
      else navigate(to)
    },
    // Stops Windows' middle-button autoscroll from starting, as it doesn't over a link.
    onMouseDown: e => {
      if (e.button === 1 && !onInner(e)) e.preventDefault()
    },
    onAuxClick: e => {
      if (e.button !== 1 || onInner(e)) return
      e.preventDefault()
      openInNewTab(to)
    },
  }
}

// A row's title as a real link to `to`, so it can be middle-clicked, Ctrl/Cmd+clicked or
// right-clicked like any link. Looks like plain text.
export function RowLink({ to, className = '', children }) {
  return (
    <Link to={to} className={`block min-w-0 ${className}`}>
      {children}
    </Link>
  )
}

// One row. Clicking anywhere on it opens `to` (see useRowLink), except on a link or button inside it.
export function ListRow({ to, children }) {
  const rowLink = useRowLink(to)
  return (
    <tr
      {...rowLink}
      className="group cursor-pointer"
    >
      {children}
    </tr>
  )
}

// One row of the card (List) view, opening `to` the same way ListRow does.
export function ListCard({ to, className = '', children }) {
  const rowLink = useRowLink(to)
  return (
    <div {...rowLink} className={`cursor-pointer ${className}`}>
      {children}
    </div>
  )
}

// A body cell. `column` is passed so it matches its header.
export function Cell({ column, className = '', children }) {
  // The hover color is on the cells, not the row: a row's background ignores the table's rounded
  // corners, so on the last row it showed square corners past them. The last row's corner cells
  // are rounded to match instead (DataTable).
  return (
    <td className={`border-t border-gray-200 px-3 py-2 align-middle text-sm group-hover:bg-gray-50 ${column.className ?? ''} ${className}`}>
      {children}
    </td>
  )
}

// Long text cut to one line, with the whole of it in a tooltip.
export function TruncatedText({ text, className = '' }) {
  return (
    <Tooltip content={text ? <span className="block max-w-sm whitespace-normal">{text}</span> : null}>
      <p className={`truncate ${className}`}>{text}</p>
    </Tooltip>
  )
}
