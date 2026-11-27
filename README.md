# Diff Speed — Faster makefun-diff

[![make.fun](https://make.fun/badge/diff-speed-01-run-20261126.svg)](https://make.fun/c/diff-speed-01-run-20261126)
[![rank](https://make.fun/badge/diff-speed-01-run-20261126/stfu-onad/diff-speed-01-run-20261126/rank.svg)](https://make.fun/c/diff-speed-01-run-20261126)
[![reward](https://make.fun/badge/diff-speed-01-run-20261126/stfu-onad/diff-speed-01-run-20261126/reward.svg)](https://make.fun/c/diff-speed-01-run-20261126)

A faster drop-in for make.fun's own makefun-diff 1.0.0: for every case's input
`{ old, new }` it returns exactly makefun-diff's patch, as one JSON string —
same lines, same Myers greedy search with the deletion tie-break, same hunks
(up to 3 kept lines around each change run, runs at most 6 kept lines apart
sharing a hunk), same `%` marker for a line with no final newline.

How it gets faster: lines are interned to integer ids once per case (the
search compares ints, not strings), the search keeps one `Int32Array` of
furthest x-positions per edit depth with no allocation in the inner loop, and
the middle loop runs unchecked whenever tracked maxima prove both candidates
always exist and stop short of the ends — falling back to the fully checked
loop the moment that stops holding, so the answer is the reference's on every
input. The script is rebuilt by tracing those arrays back, and the patch is
built into one array joined once. Fully deterministic: no clock, no
randomness, no environment dependence.

Practice: **4/4 cases identical** to the reference on the kit's practice set.

## Run it

Node 22, stdlib only, nothing to install:

```sh
mkdir -p out && MAKEFUN_INPUT_DIR=practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
```

## Layout

- `solve.js` — the fast diff: tokenize, intern, Myers with the deletion
  tie-break, traceback, patch builder
- `main.ts` — the driver: reads `/input/cases.json`, answers each case with
  `run`, writes `/output/answers.json`
- `LICENSE` — MIT
