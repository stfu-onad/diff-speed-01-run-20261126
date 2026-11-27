// A faster drop-in for make.fun's own makefun-diff 1.0.0 (MIT).
//
// run(input) returns exactly makefun-diff 1.0.0's patch of { old, new }, as one
// JSON string. Written from the rule in the house baseline's header (vendor/
// makefun-diff/index.js): lines cut after every "\n" (a "\r" is part of its
// line, a last line with no "\n" is a line too); two lines equal only when the
// same code units, newline or its absence included; common prefix, then common
// suffix of what is left; between them Myers's greedy search, keeping on each
// diagonal the path furthest into the old text and, when a deletion and an
// insertion reach the same point, the deletion's; never past either text's end;
// no edge pruning; every run of equal lines followed as far as it goes; the
// first path to reach both ends is the script. The patch: a first line
// "makefun-diff/1 old=N new=M hunks=H deleted=D inserted=I", then per hunk a
// "@ os ol ns nl" line and one line per line it covers ("="/"−"/"+" + line,
// deletions before insertions per run, up to 3 kept lines before and after a
// run, two runs at most 6 kept lines apart sharing a hunk); a line that ends
// its text with no newline is written with one and followed by "%"; identical
// texts are the first line alone.
//
// Speed: lines are interned to integer ids once per case (so the search
// compares ints, not strings; a new line absent from the old text can never
// match an old line, and new lines are never compared with each other, so
// they share one id); the search keeps one Int32Array of furthest
// x-positions per edit depth, stored as x + 1 so 0 means "no path" and a fresh
// array needs no fill, with the two edge diagonals handled outside the loop.
// The middle loop runs unchecked whenever it is provably the same as the
// checked one: every earlier depth stayed inside both texts (tracked maxima
// of old/new lines consumed, short of the ends) and no depth ever fell back,
// which by induction means every predecessor path exists and neither move can
// pass an end; any depth where that fails runs the fully checked loop instead
// and disables the fast loop for good, so the result is the reference's on
// every input, not just on the usual ones. No allocation happens in the inner
// loop; the script is rebuilt by tracing those arrays back; the patch is built
// into one array joined once. No dependency, stdlib only.

/** The patch's first word. */
export const FORMAT = 'makefun-diff/1';

/** The kept lines a hunk shows before and after each change run. */
export const CONTEXT = 3;

const KEEP = 0;
const DELETE = 1;
const INSERT = 2;

/**
 * A text's lines, each with its "\n" (the last one without, when the text does
 * not end in one). The empty text has no lines; "\n" has one, an empty line.
 */
function tokenize(text) {
  const parts = text.split('\n');
  const lines = [];
  const last = parts.length - 1;
  for (let i = 0; i < last; i++) lines.push(`${parts[i]}\n`);
  if (parts[last] !== '') lines.push(parts[last]);
  return lines;
}

/**
 * The runs of the edit script of the old lines A[a0..a1) into the new lines
 * B[b0..b1): [{ kind, count }] in order, kind 0 kept, 1 deleted, 2 inserted.
 * Myers's greedy search exactly as the header's rule states, with the
 * furthest-x arrays kept per depth so the script is traced back afterwards.
 * Each Vs[d] holds, at index k + d, the old-lines-consumed x of the furthest
 * path of d edits on diagonal k, stored as x + 1 (0: no path reaches it).
 */
function editRuns(A, B, a0, a1, b0, b1) {
  const n = a1 - a0;
  const m = b1 - b0;
  if (n === 0 && m === 0) return [];
  const Vs = [];
  // Depth 0: the common run from the start.
  const v0 = new Int32Array(1);
  let x = 0;
  let y = 0;
  while (x < n && y < m && A[a0 + x] === B[b0 + y]) {
    x++;
    y++;
  }
  v0[0] = x + 1;
  Vs.push(v0);
  if (x >= n && y >= m) return x > 0 ? [{ kind: KEEP, count: x }] : [];

  // The furthest old/new lines any path consumed at the depth just filled.
  // A later depth's middle diagonals all have both candidates exactly when
  // every earlier depth stayed inside both texts (clean) and these maxima are
  // short of the ends: then, by induction, every predecessor path exists and
  // neither a deletion nor an insertion can pass an end.
  let maxX = x;
  let maxY = y;
  let clean = true;
  const maxEdit = n + m;
  for (let d = 1; d <= maxEdit; d++) {
    const prev = Vs[d - 1];
    const v = new Int32Array(2 * d + 1);
    const fast = clean && maxX < n && maxY < m;
    let nx = 0;
    let ny = 0;
    // Diagonal k = -d: only an insertion, from diagonal -d + 1 (prev[0]).
    {
      const sIns = prev[0];
      if (sIns !== 0 && sIns - 2 + d < m) {
        let xx = sIns - 1;
        let yy = xx + d;
        while (xx < n && yy < m && A[a0 + xx] === B[b0 + yy]) {
          xx++;
          yy++;
        }
        v[0] = xx + 1;
        if (xx > nx) nx = xx;
        if (yy > ny) ny = yy;
        if (xx >= n && yy >= m) {
          Vs.push(v);
          return traceBack(Vs, d, -d, n, m);
        }
      }
    }
    if (fast) {
      // Middle diagonals, both neighbours known to exist and to stop short of
      // the ends: the candidate further into the old text, the deletion on a
      // tie, exactly as the checked loop below decides.
      for (let k = -d + 2; k <= d - 2; k += 2) {
        const idx = k + d;
        const xDel = prev[idx - 2] - 1;
        const xIns = prev[idx] - 1;
        let xx = xDel >= xIns - 1 ? xDel + 1 : xIns;
        // Follow every run of lines equal in both as far as it goes.
        let yy = xx - k;
        while (xx < n && yy < m && A[a0 + xx] === B[b0 + yy]) {
          xx++;
          yy++;
        }
        v[idx] = xx + 1;
        if (xx > nx) nx = xx;
        if (yy > ny) ny = yy;
        if (xx >= n && yy >= m) {
          Vs.push(v);
          return traceBack(Vs, d, k, n, m);
        }
      }
    } else {
      // Middle diagonals, fully checked: a move past the end of either text
      // is no candidate, and the deletion wins a tie.
      for (let k = -d + 2; k <= d - 2; k += 2) {
        const idx = k + d;
        const sDel = prev[idx - 2];
        const sIns = prev[idx];
        const xDel = sDel - 1;
        const xIns = sIns - 1;
        const canRemove = sDel !== 0 && xDel < n;
        const canAdd = sIns !== 0 && xIns - 1 - k < m;
        if (!canRemove && !canAdd) continue;
        const byDeletion = canRemove ? xDel : -2;
        const byInsertion = canAdd ? xIns - 1 : -2;
        let xx = byDeletion >= byInsertion ? xDel + 1 : xIns;
        let yy = xx - k;
        while (xx < n && yy < m && A[a0 + xx] === B[b0 + yy]) {
          xx++;
          yy++;
        }
        v[idx] = xx + 1;
        if (xx > nx) nx = xx;
        if (yy > ny) ny = yy;
        if (xx >= n && yy >= m) {
          Vs.push(v);
          return traceBack(Vs, d, k, n, m);
        }
      }
    }
    // Diagonal k = d: only a deletion, from diagonal d - 1 (prev[2d - 2]).
    {
      const sDel = prev[2 * d - 2];
      if (sDel !== 0 && sDel - 1 < n) {
        let xx = sDel;
        let yy = xx - d;
        while (xx < n && yy < m && A[a0 + xx] === B[b0 + yy]) {
          xx++;
          yy++;
        }
        v[2 * d] = xx + 1;
        if (xx > nx) nx = xx;
        if (yy > ny) ny = yy;
        if (xx >= n && yy >= m) {
          Vs.push(v);
          return traceBack(Vs, d, d, n, m);
        }
      }
    }
    maxX = nx;
    maxY = ny;
    if (!fast) clean = false;
    Vs.push(v);
  }
  throw new Error('makefun-diff: the search ended without reaching both ends');
}

/**
 * Rebuild the runs of the first path to reach both ends, from the furthest-x
 * arrays: walk back from (d, k), re-deciding each step the way the search
 * did, and collect each step's kept run then its one edit, in reverse. The
 * bounds in each step match the search's exactly (a deletion needs the d-1
 * path short of the old end; an insertion needs it short of the new end on
 * its diagonal).
 */
function traceBack(Vs, d, k, n, m) {
  const segKind = [];
  const segCount = [];
  let cd = d;
  let ck = k;
  while (cd > 0) {
    const prev = Vs[cd - 1];
    const idx = ck + cd;
    const sDel = idx - 2 >= 0 ? prev[idx - 2] : 0;
    const sIns = idx < prev.length ? prev[idx] : 0;
    const xDel = sDel - 1;
    const xIns = sIns - 1;
    const canRemove = sDel !== 0 && xDel < n;
    const canAdd = sIns !== 0 && xIns - 1 - ck < m;
    const byDeletion = canRemove ? xDel : -2;
    const byInsertion = canAdd ? xIns - 1 : -2;
    let xEdit;
    let pk;
    let kind;
    if (byDeletion >= byInsertion) {
      xEdit = xDel + 1;
      pk = ck - 1;
      kind = DELETE;
    } else {
      xEdit = xIns;
      pk = ck + 1;
      kind = INSERT;
    }
    const cur = Vs[cd][idx] - 1;
    const snake = cur - xEdit;
    if (snake > 0) {
      segKind.push(KEEP);
      segCount.push(snake);
    }
    segKind.push(kind);
    segCount.push(1);
    cd--;
    ck = pk;
  }
  const s0 = Vs[0][0] - 1;
  if (s0 > 0) {
    segKind.push(KEEP);
    segCount.push(s0);
  }
  const runs = [];
  for (let i = segKind.length - 1; i >= 0; i--) {
    const kind = segKind[i];
    const count = segCount[i];
    const last = runs[runs.length - 1];
    if (last !== undefined && last.kind === kind) last.count += count;
    else runs.push({ kind, count });
  }
  return runs;
}

/** make.fun's own patch of input.old into input.new (the header's rule). */
export function run(input) {
  if (input === null || typeof input !== 'object' || typeof input.old !== 'string' || typeof input.new !== 'string') {
    throw new TypeError('makefun-diff: the input is { old, new }, two strings');
  }
  const a = tokenize(input.old);
  const b = tokenize(input.new);
  const n = a.length;
  const m = b.length;

  // Intern each distinct old line to an integer id, so the search compares
  // ints. The line strings stay in a and b for the patch. A new line absent
  // from the old text can never match an old line, and new lines are never
  // compared with each other, so they all share one id.
  const ids = new Map();
  const A = new Int32Array(n);
  const B = new Int32Array(m);
  let nextId = 0;
  for (let i = 0; i < n; i++) {
    const line = a[i];
    let id = ids.get(line);
    if (id === undefined) {
      id = nextId++;
      ids.set(line, id);
    }
    A[i] = id;
  }
  const NEW_ONLY = nextId;
  for (let i = 0; i < m; i++) {
    const id = ids.get(b[i]);
    B[i] = id === undefined ? NEW_ONLY : id;
  }

  // The common prefix, then the common suffix of what is left.
  let prefix = 0;
  while (prefix < n && prefix < m && A[prefix] === B[prefix]) prefix++;
  let suffix = 0;
  while (suffix < n - prefix && suffix < m - prefix && A[n - 1 - suffix] === B[m - 1 - suffix]) suffix++;
  const runs = [];
  if (prefix > 0) runs.push({ kind: KEEP, count: prefix });
  runs.push(...editRuns(A, B, prefix, n - suffix, prefix, m - suffix));
  if (suffix > 0) runs.push({ kind: KEEP, count: suffix });

  // The change runs: each a stretch of deletions and insertions between two
  // kept lines, at old line o and new line p.
  const changes = [];
  let o = 0;
  let p = 0;
  let deleted = 0;
  let inserted = 0;
  for (const r of runs) {
    if (r.kind === KEEP) {
      o += r.count;
      p += r.count;
      continue;
    }
    let c = changes[changes.length - 1];
    if (c === undefined || c.o + c.dels !== o || c.p + c.ins !== p) {
      c = { o, p, dels: 0, ins: 0 };
      changes.push(c);
    }
    if (r.kind === DELETE) {
      c.dels += r.count;
      o += r.count;
      deleted += r.count;
    } else {
      c.ins += r.count;
      p += r.count;
      inserted += r.count;
    }
  }

  // The hunks: change runs at most 2 * CONTEXT kept lines apart share one.
  const hunks = [];
  for (const c of changes) {
    const h = hunks[hunks.length - 1];
    const prev = h !== undefined ? h[h.length - 1] : undefined;
    if (prev !== undefined && c.o - (prev.o + prev.dels) <= 2 * CONTEXT) h.push(c);
    else hunks.push([c]);
  }
  const out = [`${FORMAT} old=${n} new=${m} hunks=${hunks.length} deleted=${deleted} inserted=${inserted}\n`];
  for (const h of hunks) {
    const first = h[0];
    const last = h[h.length - 1];
    const oldStart = Math.max(0, first.o - CONTEXT);
    const newStart = first.p - (first.o - oldStart);
    const after = Math.min(CONTEXT, n - (last.o + last.dels));
    const oldEnd = last.o + last.dels + after;
    const newEnd = last.p + last.ins + after;
    out.push(`@ ${oldStart + 1} ${oldEnd - oldStart} ${newStart + 1} ${newEnd - newStart}\n`);
    let at = oldStart;
    for (const c of h) {
      for (; at < c.o; at++) {
        const line = a[at];
        out.push(line.endsWith('\n') ? `=${line}` : `=${line}\n%\n`);
      }
      for (let i = 0; i < c.dels; i++) {
        const line = a[c.o + i];
        out.push(line.endsWith('\n') ? `-${line}` : `-${line}\n%\n`);
      }
      for (let i = 0; i < c.ins; i++) {
        const line = b[c.p + i];
        out.push(line.endsWith('\n') ? `+${line}` : `+${line}\n%\n`);
      }
      at = c.o + c.dels;
    }
    for (; at < oldEnd; at++) {
      const line = a[at];
      out.push(line.endsWith('\n') ? `=${line}` : `=${line}\n%\n`);
    }
  }
  return out.join('');
}
