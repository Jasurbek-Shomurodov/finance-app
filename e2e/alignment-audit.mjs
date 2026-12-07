// The alignment rules of docs/agents/interface.md (Alignment), measured on the rendered page. `alignmentProblems`
// runs inside the browser (`page.evaluate(alignmentProblems)`) and returns one line per problem, so a failure names
// the row and the control. e2e/alignment.spec.mjs runs it on every screen, tab and dialog; the /dr size sweep
// (.claude/skills/dr/scripts/size-sweep.mjs) runs it at every width.
//
// 1. Controls in one row: fields that sit side by side (a flex row or grid whose children each hold one control)
//    share one top and one height, whether or not each has a label above it. A note (textarea) is as tall as its
//    text and is left out; a button without a box is centred on the row.
// 2. Table columns: a header starts (or ends) where its column's cells do.
//
// `data-align-skip` on a row, a control or a table leaves it out; say why beside it.

/** Runs in the page. `root` is a selector for the part to measure (the open dialog), the whole document without it. */
export function alignmentProblems(root) {
  const scope = root ? [...document.querySelectorAll(root)].pop() : document.body;
  if (!scope) return [];
  const tolerance = 1.5;
  const shown = element => element.getClientRects().length > 0 && element.checkVisibility({ visibilityProperty: true, opacityProperty: true, contentVisibilityAuto: true });
  const clippedAway = element => { for (let parent = element; parent && parent !== document.body; parent = parent.parentElement) { const style = getComputedStyle(parent); if (style.clipPath !== 'none' && parent.offsetWidth <= 1) return true; } return false; };
  const name = element => {
    const text = (element.getAttribute('aria-label') || element.getAttribute('placeholder') || element.innerText || element.getAttribute('name') || '').trim().replace(/\s+/g, ' ').slice(0, 28);
    const classes = String(element.className?.baseVal ?? element.className ?? '').split(/\s+/).filter(word => word && !/[:[\]/]/.test(word)).slice(0, 2).join('.');
    return element.tagName.toLowerCase() + (classes ? '.' + classes : '') + (text ? ` "${text}"` : '');
  };
  const problems = [];

  // ── 1. Controls in one row ────────────────────────────────────────────────────────────────────────────────────
  // A control is what a person fills in, picks or presses. One inside another (a segmented option, a picker's own
  // input) counts as its outermost.
  const entry = 'input:not([type=hidden],[type=checkbox],[type=radio],[type=range],[type=file],[type=color]),select,.date-picker-trigger,[data-slot=select-trigger],[role=combobox]';
  const control = entry + ',.segmented:not(.page-tabs),button,[role=button],a[data-slot=button]';
  const controls = [...scope.querySelectorAll(control)].filter(element => shown(element) && !clippedAway(element)
    && !element.closest('[data-align-skip],table,svg,.sr-only,[data-slot=sidebar],[role=menu],[role=listbox],.month-calendar,.pos-month')
    && !element.parentElement.closest(control) && !element.matches('.info-hint,[role=switch],[data-slot=switch]'));
  const isEntry = element => element.matches(entry) || element.matches('.segmented');
  // A button drawn as a box (a fill or an edge) is sized like a field. One drawn as words or as an icon alone (a
  // row's name that opens it, a remove cross) is centred on the row instead.
  const boxed = element => { const style = getComputedStyle(element); return !/^(rgba\(0, 0, 0, 0\)|transparent)$/.test(style.backgroundColor) || parseFloat(style.borderTopWidth) > 0 && !/^(rgba\(0, 0, 0, 0\)|transparent)$/.test(style.borderTopColor); };
  const iconOnly = element => element.matches('button,[role=button],a') && (!element.innerText.trim() || !boxed(element));
  const rowLike = element => { const style = getComputedStyle(element); return (/flex/.test(style.display) && !/column/.test(style.flexDirection)) || /grid/.test(style.display); };
  // Each row container with the controls its direct children hold, one control per child.
  const rows = new Map();
  for (const element of controls) {
    for (let child = element, parent = element.parentElement; parent && scope.contains(parent); child = parent, parent = parent.parentElement) {
      if (!rowLike(parent)) continue;
      const held = controls.filter(other => child.contains(other));
      if (held.length !== 1) break;
      if (!rows.has(parent)) rows.set(parent, new Set());
      rows.get(parent).add(element);
      break;
    }
  }
  for (const [row, members] of rows) {
    // Children that wrapped onto another line are another row.
    const lines = [];
    for (const element of [...members].sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top)) {
      const box = element.getBoundingClientRect();
      const line = lines.find(other => { const overlap = Math.min(other.bottom, box.bottom) - Math.max(other.top, box.top); return overlap > Math.min(other.bottom - other.top, box.height) / 2; });
      if (line) { line.items.push(element); line.top = Math.min(line.top, box.top); line.bottom = Math.max(line.bottom, box.bottom); } else lines.push({ top: box.top, bottom: box.bottom, items: [element] });
    }
    for (const line of lines) {
      if (line.items.length < 2 || !line.items.some(isEntry)) continue;
      const sized = line.items.filter(element => !iconOnly(element));
      const reference = sized.find(isEntry).getBoundingClientRect();
      const off = [];
      for (const element of sized) {
        const box = element.getBoundingClientRect();
        if (Math.abs(box.top - reference.top) > tolerance) off.push(`${name(element)} sits ${Math.round((box.top - reference.top) * 10) / 10}px ${box.top > reference.top ? 'lower' : 'higher'}`);
        else if (Math.abs(box.height - reference.height) > tolerance) off.push(`${name(element)} is ${Math.round(box.height)}px tall, not ${Math.round(reference.height)}px`);
      }
      for (const element of line.items.filter(iconOnly)) {
        const box = element.getBoundingClientRect();
        const shift = box.top + box.height / 2 - (reference.top + reference.height / 2);
        if (Math.abs(shift) > tolerance) off.push(`${name(element)} is ${Math.round(Math.abs(shift) * 10) / 10}px off the row's centre`);
      }
      if (off.length) problems.push(`controls in ${name(row).split(' "')[0]}: ${off.join('; ')} (beside ${name(sized.find(isEntry))})`);
    }
  }

  // ── 2. Table columns ──────────────────────────────────────────────────────────────────────────────────────────
  const contentBox = cell => { const range = document.createRange(); range.selectNodeContents(cell); const boxes = [...range.getClientRects()].filter(box => box.width > 0 && box.height > 0); return boxes.length ? { left: Math.min(...boxes.map(box => box.left)), right: Math.max(...boxes.map(box => box.right)) } : null; };
  const innerBox = cell => { const box = cell.getBoundingClientRect(), style = getComputedStyle(cell); return { left: box.left + parseFloat(style.paddingLeft) + parseFloat(style.borderLeftWidth), right: box.right - parseFloat(style.paddingRight) - parseFloat(style.borderRightWidth) }; };
  // Where a cell's content sits in the room it has: 'left', 'right', 'center', or null when it fills the room.
  const side = cell => {
    const content = contentBox(cell); if (!content) return null;
    const inner = innerBox(cell), before = content.left - inner.left, after = inner.right - content.right;
    if (before <= tolerance && after <= tolerance) return null;
    return before <= tolerance ? 'left' : after <= tolerance ? 'right' : Math.abs(before - after) <= 2 * tolerance ? 'center' : 'inside';
  };
  for (const table of scope.querySelectorAll('table')) {
    if (!shown(table) || table.closest('[data-align-skip]')) continue;
    const headers = [...table.querySelectorAll(':scope > thead > tr:last-child > *')];
    if (!headers.length || headers.some(cell => cell.colSpan > 1) || !shown(headers[0]) || clippedAway(headers[0]) || getComputedStyle(headers[0]).display !== 'table-cell') continue;
    const body = [...table.querySelectorAll(':scope > tbody > tr')].filter(line => shown(line) && line.children.length === headers.length && [...line.children].every(cell => cell.colSpan === 1)).slice(0, 6);
    headers.forEach((header, column) => {
      if (!header.textContent.trim() || !shown(header)) return;
      const sides = body.map(line => ({ cell: line.children[column], side: side(line.children[column]) })).filter(found => found.side && found.side !== 'inside');
      if (!sides.length) return;
      const counts = sides.reduce((all, found) => ({ ...all, [found.side]: (all[found.side] ?? 0) + 1 }), {});
      const wanted = Object.keys(counts).sort((a, b) => counts[b] - counts[a])[0];
      const cell = sides.find(found => found.side === wanted).cell;
      const head = contentBox(header), data = contentBox(cell);
      if (!head || !data) return;
      const gap = wanted === 'left' ? head.left - data.left : wanted === 'right' ? head.right - data.right : (head.left + head.right - data.left - data.right) / 2;
      // A header wider than its column's figures cannot share their edge; it must still sit on the same side.
      const fits = wanted === 'center' || side(header) === wanted || side(header) === null;
      if (Math.abs(gap) > tolerance || !fits) problems.push(`table column ${name(header)}: the header is ${Math.round(Math.abs(gap))}px ${gap > 0 ? 'right' : 'left'} of its cells, which sit to the ${wanted}`);
    });
  }
  return problems;
}
