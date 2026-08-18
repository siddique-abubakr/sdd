# Plan: JSON cleaner tool

## 1. Summary

A new internal tool at `/tools/json-cleaner`. The user pastes any text (well-formed, partially-formed, or junk); the tool runs a repair loop (close quotes, strip trailing commas, balance brackets, etc.) until `JSON.parse` succeeds; then walks the resulting tree and renders it as a navigable, indented view. Best-effort: if the input can never be parsed, the tool falls back to a "recovered" panel that lists every token/segment that was dropped or wrapped, so the user can copy data back. No data is silently lost — if a fragment can't be parsed, it's quoted and surfaced, not discarded.

## 2. Current state analysis

- `sdd` is the CSV-import + CRM-sync admin portal. The existing UI is a tailwind/lucide-react Pages-Router app with `Layout` (header + bell + footer) and pages under `/`, `/imports`, `/imports/<jobId>`, `/imports/<jobId>/data`.
- No JSON tooling exists. `lucide-react` is the icon set; `Tailwind` is styling. No JSON-parser library is installed — `JSON.parse` is sufficient for the parsing side; tree rendering is plain JS.
- The header has room for a second icon next to the bell. Adding a "Tools" link in the navbar (or a dropdown) is the cleanest discoverability path.
- The `Layout` component already wraps every page; the new page just sits under `src/pages/tools/json-cleaner.tsx` and uses `Layout` for consistency.

## 3. Proposed changes

### 3.1 New page: `src/pages/tools/json-cleaner.tsx`

Pages-Router component. Default export. Layout-children structure:

- **Header**: "JSON Cleaner" — small description, "Paste, repair, validate, present."
- **Two-column layout** (stacks on mobile):
  - **Left column — input textarea**:
    - A monospace `<textarea>` with `rows={20}` pre-filled with the sample messy JSON.
    - Buttons: "Clean", "Clear", "Load sample".
    - A small status line under the textarea: "Last attempt took N repairs (M iterations) to reach valid JSON."
  - **Right column — output**:
    - **Tree view**: indented render of the parsed JSON. Each node is a `<details>` (collapsed by default) so users can drill into objects/arrays. Primitive values rendered as colored tokens: strings green, numbers blue, booleans orange, nulls grey.
    - **Repair log**: a small `data` panel listing what was changed (e.g., "Closed 3 unclosed quotes", "Removed 2 trailing commas", "Wrapped 1 invalid fragment as a string"). Each entry is a short bullet.
    - **Dropped / recovered panel** (only visible if anything was dropped): a `<details>` labelled "0 tokens recovered" (or "N tokens recovered"). Body lists the dropped/wrapped fragments in `<pre>` blocks so the user can copy them back.
- **Footer**: "Copy output" button copies the cleaned JSON-string to clipboard.

### 3.2 Pure-function helper: `src/lib/jsonCleaner.ts`

Server-side-resolvable (no DOM), so the file lives in `src/lib/`. Public API:

```ts
export interface CleanResult {
  ok: boolean;                       // true if the final parse succeeded
  cleaned: string;                   // the cleaned JSON string (may be partial)
  parsed: unknown | null;            // the parsed JSON, or null if repair failed
  iterations: number;                // how many fix-and-reparse loops we ran
  repairLog: string[];               // human-readable list of changes
  recovered: string[];               // tokens we had to wrap or skip
}

// Apply a series of common JSON repairs and return when JSON.parse succeeds.
// If the input is already valid, returns in 1 iteration with no changes.
export function cleanJson(input: string, maxIterations?: number): CleanResult;
```

Repair strategies (in order, each iteration tries all of them until `JSON.parse` succeeds or the iteration count is hit):

1. **Trim BOM / leading whitespace**.
2. **Strip JS-style comments** (`// ...` and `/* ... */`). Watch for `:` inside comments — eats until newline.
3. **Remove trailing commas** before `}` or `]`.
4. **Smart-quote single-quoted strings** to double-quoted (escape inner double quotes). Skip if the result would change the meaning of nested escapes.
5. **Close unclosed quotes, brackets, braces**. Walk the token stream and track open `"`, `[`, `{`. Append the missing closes at the end if the token stream is unbalanced.
6. **Normalize Python literals** (`True`, `False`, `None`) and JS literals (`undefined`, `NaN`) to JSON equivalents (`true`, `false`, `null`).
7. **Wrap unparseable fragments** as quoted strings. If a value position has a token that doesn't parse, wrap the next N tokens until a likely boundary (`,"`, `}`, `]`, end-of-input) as a string, prefix the value with a warning, and continue.

Each transition is logged to `repairLog`. Tokens that got wrapped or skipped because they couldn't be coerced go to `recovered` with the original substring.

The function is **pure** (no React, no DOM) and **total**: it always returns a `CleanResult`. The `ok` flag tells the UI whether the recovered output is fully valid JSON or partial.

### 3.3 Tree walker: `src/components/JsonTree.tsx`

A small client component that takes any `unknown` and renders the recursive tree:

```tsx
<JsonTree value={parsed} path="$" />
```

- Each level uses a `<details>` with a `<summary>` for the key/index.
- Primitive values rendered with a colored inline token (`<span class="text-accent-ok">"alice"</span>` etc.).
- Stable expansion: arrays and objects >50 nodes collapse by default with a "show N more" toggle.
- Long string values truncate at 100 chars with a "show full" toggle.
- Hover on any node shows the JSON path (`$.rubric.criterias[0].name`).

### 3.4 Navbar entry

Two options:

- **Add a "Tools" link next to the bell** in `src/components/Layout.tsx`. Plain text link, `/tools/json-cleaner` as the first entry under a future "Tools" submenu.
- **Add a Tools menu as a submenu** under a new bell-adjacent icon.

For v1: a single visible link in the header is simpler and matches the existing discoverability pattern. The header is updated to include:

```tsx
<Link href="/tools/json-cleaner" className="text-[11px] uppercase tracking-[0.2em] text-zinc-400 hover:text-zinc-100">
  json cleaner
</Link>
```

### 3.5 The "data lost" panel

The user's primary concern: "don't lose any data". The panel implements this by:

- Capturing every substring that was wrapped, deleted, or replaced.
- Displaying the count in the section title: "0 tokens recovered" → "1 token recovered" → "N tokens recovered".
- Showing each recovered fragment in a `<pre>` block with a "copy" button so the user can paste it back into their input.
- If `ok = false`, the panel is replaced with a stronger message: "We could not parse this input. Here's everything we kept:" with the wrapped fragments shown verbatim.

### 3.6 Sample messy-JSON loader

The "Load sample" button prefills the textarea with a hand-crafted messy JSON (a malformed version of the rubric example the user shared) so the user can see the tool without needing to paste. The sample is intentionally messy: trailing commas, a single-quoted key, an unclosed object, and a `True` boolean. After clean, it should round-trip to properly formatted JSON.

### 3.7 Files added

- `src/pages/tools/json-cleaner.tsx` (~180 lines)
- `src/lib/jsonCleaner.ts` (~120 lines, pure)
- `src/components/JsonTree.tsx` (~80 lines)
- `src/components/Layout.tsx` (modified — add the link)

### 3.8 Files modified

- `src/components/Layout.tsx` — add the JSON-Cleaner link in the header.
- `AGENTS.md` § 5 — append a dated entry about the "best-effort+recovery-panel" pattern for unauthenticated user-input tooling.

## 4. Assumptions and decisions

- **No new dependencies**. `JSON.parse` is enough for the parsing; rendering is plain JS. This avoids touching `package.json` for a focused tool.
- **Repair order is deterministic**. The same input always produces the same output. Test cases pin this.
- **No persistence**. The tool is stateless — no localStorage, no DB. Inputs and outputs stay in the browser.
- **No server-side concerns**. The repair loop runs in the user's browser. The page is a static export; no `/api` route is needed.
- **Security**: the input is rendered as text in a `<pre>` block (no `dangerouslySetInnerHTML`). Tree rendering uses keyed React components; no `eval`, no `Function(...)` construction, no untrusted-string injection.
- **The text is purely a JSON formatter/cleaner**. It does NOT validate against a schema (e.g., the rubric structure) — that's a separate spec. Adding a schema would balloon scope.

## 5. Verification steps

After implementation, from a fresh `npm run dev`:

1. **Pure-success baseline**:
   - Open `/tools/json-cleaner`, paste the rubric example verbatim.
   - Click "Clean". Expect: status line "1 iteration, 0 changes", output tree shows the full structure, repair log is empty, "0 tokens recovered" panel visible.

2. **Known messy input**:
   - Click "Load sample". Expect: textarea populated with hand-crafted messy JSON.
   - Click "Clean". Expect: status line "N iterations, M changes", output tree shows the parsed structure, repair log lists the changes, "0 tokens recovered" if every fragment parsed.

3. **Genuinely broken input**:
   - Paste `{ "key": "value, "broken`: ...
   - Click "Clean". Expect: the loop terminates with `ok = false`; the "recovered" panel shows the unwrapped fragment; the user can copy the recovered fragment back.

4. **No data loss contract**:
   - Take a payload with a known substring (e.g., the literal `{"u": 1, "v": <malformed>}` where `<malformed>` is gibberish). After clean, the recovered panel must contain the gibberish verbatim under a "wrapped as string" header. Garbage in, garbage out — but garbage is preserved.

5. **Empty input**:
   - Empty textarea + "Clean". Expect: a friendly "no input" message, no crash.

6. **Large input**:
   - Paste a 50kB JSON. Expect: clean finishes in <500ms (Node-side V8 is fast), tree renders with a "show N more" message for any object >50 nodes.

7. **Workflow + non-functional**:
   - `npm run check` clean.
   - `npm run lint` clean.
   - `npx tsx scripts/check-doc-sync.ts` → 100% OK.
   - One commit per task per AGENTS.md § 6.2.

## 6. Out of scope (deferred)

- Schema validation (e.g., "this is a rubric JSON").
- JSON Pointer / JSON Patch editing.
- Saving cleaned JSON to disk.
- Diffing two cleaned JSONs.
- Multi-file batch (e.g., cleaning JSON Lines).
- A schema-aware "fix what you can" mode (e.g., "convert an array of one row into an array of many").

## 7. Rough task order (one commit per task per AGENTS.md § 6.2)

1. **`src/lib/jsonCleaner.ts`** — pure-function repair loop with full test coverage. Verify in isolation: 5 representative inputs (clean, trailing-comma, single-quoted, unclosed-bracket, unrecoverable).
2. **`src/components/JsonTree.tsx`** — recursive tree renderer. Verify with a small fixture.
3. **`src/pages/tools/json-cleaner.tsx`** — page composition: textarea + tree + log + recovered panel + repair orchestrator.
4. **`src/components/Layout.tsx`** — add the "json cleaner" link in the header.
5. **AGENTS.md § 5 lessons learned** + final doc-sync green + ff-merge to develop.

Exact change-id: `json-cleaner-tool` (verb-led, matches the spec dir convention).
