# Plan: Robust compiler for stringified JSON

## 1. Summary

The current JSON cleaner is a single-pass tokenizer + reconstructor that works on a single layer of JSON. The user's test case (`test.json`) is a **stringified JSON** — the file content is a JSON-encoded string that contains JSON. The compiler currently treats the leading `\` as a stray symbol and the inner content as an unclosed string, dropping everything into `removed`. The output is `{}`.

The contract I'm raising: the compiler must handle **stringified JSON** (a JSON string that itself contains JSON syntax with backslash-escapes) and recover the inner JSON tree. The strategy is a **two-stage pipeline**:

1. **Stage 1 — Find the outermost JSON string.** If the input starts with `"`, the compiler treats the entire content as a JSON string. Decode the JSON-escape sequences (`\\` → `\`, `\"` → `"`, `\n`, `\t`, etc.) and emit the unescaped content.

2. **Stage 2 — Tokenize + reconstructor (existing).** Run the existing compile pass on the unescaped content. The result is the final tree.

If the input is **already raw JSON** (no leading `"`), the compiler skips stage 1 and runs stage 2 directly. This preserves backward compatibility.

The new architecture lets the compiler handle any of these shapes without an LLM:
- `{"a": 1, "b": [2, 3]}` — raw JSON.
- `"{\"a\": 1, \"b\": [2, 3]}"` — JSON-encoded JSON (stringified).
- Mixed shapes with stray tokens dropped into `removed`.

The user wants this to be robust enough to handle the test.json without an LLM. The plan adds the unescape pass and broadens the tokenizer to handle JSON-escape sequences as a first-class concern.

## 2. Current state analysis

- `src/lib/jsonCleaner.ts` exposes `cleanJson(input: string)` returning `CleanResult`. The pipeline is `tokenize` → `reconstruct`. UNKNOWN tokens go into `removed`; the rest goes into a JSON tree.
- `scripts/json-cleaner-smoke.ts` has 18 scenarios; all pass.
- The tokenizer's stray-token branch breaks at `{}[],:`, `"`, `'`. The `\` character itself isn't a structural break, so it gets accumulated into the next stray-token chunk.
- `test.json` content begins with `{\"staff": ...}`. The leading `\` is a stray symbol. The chunk-until-quote rule then captures the entire content as an unclosed string. Result: `cleaned = "{}"`, `removed = [<backslash>, <whole escaped content>]`.
- The compile path is fundamentally a single layer. There's no notion of "un-stringify the outer string first, then parse the inner content."

## 3. Proposed changes

### 3.1 Pre-pass: detect stringified JSON

Before tokenizing, the helper checks if the input **starts with `"`** after stripping leading whitespace. If so, the compiler's pipeline becomes:

1. **Scan for the matching closing quote** (the first unescaped `"` — not preceded by `\`).
2. **Decode the contents** as a JSON string: `\\` → `\`, `\"` → `"`, `\/` → `/`, `\n`, `\r`, `\t`, `\b`, `\f`, `\uXXXX` → unicode code points.
3. **Recurse** on the decoded content: `cleanJson(decoded)`.
4. The `cleaned` field of the result is the same as the inner compiler's `cleaned` (preserving the recursive structure).
5. The `removed` field is the union of: any pre-text (BOM, whitespace) and the inner compiler's `removed`. Plus any chars after the closing quote that weren't part of the string (rare).

If the input does NOT start with `"`, skip stage 1 entirely.

### 3.2 Tokenizer: handle `\` as an escape marker

The tokenizer's current stray-token branch treats `\` as an arbitrary character. The new tokenizer recognizes that `\` followed by `"` or `\\` is a JSON escape sequence (even outside a string). When the stray-token accumulator encounters `\\` or `\"`, it treats the pair as a unit and includes both characters in the chunk.

This change is small: in the stray-token break-condition, when we see `\`, look ahead at the next character:
- If it's `"`, `\\`, `/`, `b`, `f`, `n`, `r`, `t`, or `uXXXX`, include the escape pair in the chunk.
- Otherwise, include just the `\` alone.

This way `\\"` in the input is captured as a single 2-char chunk `\\"`, not split into `\` and `"`.

### 3.3 Reconstructor: treat `\uXXXX` as a STRING value

When the tokenizer encounters a `\uXXXX` escape sequence, it can emit a STRING token with the decoded character. That's already the case for in-string escapes. Outside a string, it can be treated as a stray token (or wrapped as a string). The decision: keep it as a stray token for now — it's not a common case and the `removed` panel captures it.

### 3.4 New file: `scripts/test-json-cleaner.ts`

A new smoke test that loads `test.json` from the repo root and runs `cleanJson` on it. The script asserts:

- `cleaned` is valid JSON (`JSON.parse(cleaned)` succeeds).
- The parsed tree has the keys `staff`, `attachments`, `rubric`.
- The `rubric.criterias` is an array of at least 24 items.
- Each criteria has `name`, `order_num`, `label`, `is_automated`, `feedback`, `prompt`, `options` fields.
- Each option has `name`, `points`, `order_num`, `label`, `explanation`.

This is the **acceptance test** for the new compiler. The script fails if any of these assertions don't hold.

### 3.5 Files changed

- `src/lib/jsonCleaner.ts` — add the unescape pre-pass; teach the tokenizer about `\X` escape sequences.
- `scripts/test-json-cleaner.ts` — new file, the acceptance test.
- `scripts/json-cleaner-smoke.ts` — add a scenario for the stringified-JSON case.
- `AGENTS.md` § 5 — append a lesson on the unescape pre-pass.

### 3.6 Files NOT changed

- `src/components/JsonTree.tsx` — the renderer doesn't care about the input shape.
- `src/pages/tools/json-cleaner.tsx` — already supports the new contract via `removed`.
- The rest of the app.

## 4. Assumptions and decisions

- **Single-pass depth.** The unescape pass handles one level of stringification. If the user's input is `"{...}"` where the inner is also stringified, the OUTPUT of the inner `cleanJson` is itself a JSON string, and the user has to clean it again. The single-pass constraint is the spec's "single-pass" invariant. We can revisit multi-pass cleaning in a future spec.
- **No limit on string length.** The stringified JSON in test.json is ~38 KB. The compiler handles it in-memory; no streaming.
- **The stringified layer is implicit.** The compiler doesn't gain a new field on `CleanResult` for the unescaped layer. The recursion is transparent: the user sees the same shape (`cleaned`, `parsed`, `removed`) regardless of whether the input was raw or stringified.
- **The `removed` field carries across layers.** If the outer string had unescaped characters that were dropped, those go into `removed` too. The union occurs at the top level.
- **Backward compatibility.** A raw JSON input still goes through the same path. The unescape pass is opt-in via the leading `"` check.

## 5. Verification steps

1. **Unescape pre-pass**:
   - Open `test.json` in the page, paste it into the textarea, click Clean.
   - Expect: the tree view shows `staff`, `attachments`, `rubric` with `criterias` array expanded.
   - The "removed" panel is empty or has a benign unescape artifact.

2. **Run the new acceptance test**:
   - `npx tsx scripts/test-json-cleaner.ts`
   - Expect: all assertions pass; the script exits 0.

3. **Run the existing smoke**:
   - `npx tsx scripts/json-cleaner-smoke.ts`
   - All 18 scenarios still pass.

4. **Round-trip the output**:
   - The `cleaned` field is valid JSON. `JSON.parse(r.cleaned)` succeeds.
   - The parsed tree has all 24 criteria entries with the expected fields.

5. **Workflow + non-functional**:
   - `npm run check` clean.
   - `npm run lint` clean.
   - `npx tsx scripts/check-doc-sync.ts` → 100% OK.

## 6. Out of scope (deferred)

- Multi-level nested stringification (e.g., `"{...}"` where the inner is itself stringified).
- Detection of other quote styles (e.g., `'`-quoted strings, Python/JS string literals).
- Schema-aware cleaning (e.g., "this is a rubric JSON — enforce the schema").
- The full LLM alternative. The compiler is the deterministic floor; the LLM is the pragmatic ceiling.

## 7. Rough task order (one commit per task per AGENTS.md § 6.2)

1. **Add the unescape pre-pass to `cleanJson`.** Detect `"`-prefixed input, decode the JSON-escape sequence, recurse. Validate with the test.json case.
2. **Teach the tokenizer about `\X` escape sequences in the stray-token branch.** Include `\\` and `\"` pairs in stray chunks. Add 2 more smoke scenarios.
3. **AGENTS.md lesson + final doc-sync green + ff-merge to develop.**

Exact change-id: `json-cleaner-unescape`. The branch is `feat/json-cleaner-unescape`.

## 8. The expected behavior on `test.json`

Input (literal): `{\"staff": {}, \"attachments\": [], \"rubric\": {"scoring_method": "manual", "criterias": [{...}, ...]}}`

Pipeline:
1. Pre-pass: input starts with `"`. Find the matching unescaped closing `"` at the end. Decode the JSON-escape sequences. Result: `{"staff": {}, "attachments": [], "rubric": {"scoring_method": "manual", "criterias": [...]}}` (a clean JSON string).
2. Recurse: `cleanJson(<cleaned>)`. The inner call sees raw JSON, parses it through the existing pipeline, returns the full tree.
3. The outer `removed` may include a couple of stray tokens (the decoding process can leave trailing junk). The tree is the full rubric JSON.

That's the goal. The tree has `staff`, `attachments`, `rubric`, with `criterias` being a 24-item array of criteria.
