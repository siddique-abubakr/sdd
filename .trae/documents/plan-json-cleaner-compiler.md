# Plan: JSON cleaner as a proper compiler

## 1. Summary

The current `cleanJson` is a regex-style fixer: it tries seven strategies (`stripComments`, `removeTrailingCommas`, `smartQuoteSingleQuotes`, etc.) and, when the input still won't parse, **wraps** the offending fragment as a quoted string so the surrounding structure stays valid. That's the wrong metaphor for "JSON cleaner" — a real JSON parser is a compiler that **drops** tokens that don't conform to the JSON grammar. The wrapping behavior is also a silent data-corruption trap: `<gibberish>` becomes the literal string `"<gibberish>"` in the parsed output, which the user can read as legitimate JSON data.

This spec replaces the regex-loop with a real two-stage compiler:

  **Stage 1 — Tokenize.** Walk the input character-by-character (single-pass tokenizer, like the helpers in `jsonCleaner.ts`, but with a clean state machine). Emit a stream of typed tokens: `STRING`, `NUMBER`, `TRUE`, `FALSE`, `NULL`, `OBJECT_START`, `OBJECT_END`, `ARRAY_START`, `ARRAY_END`, `COLON`, `COMMA`, `EOF`. Anything that doesn't fit (e.g. `<`, `=`, raw words like `True`, `False`, `None`, `undefined`, `NaN`, `def`, `123abc`, stray symbols, unmatched punctuation) goes into a side channel called `UNKNOWN` with the original substring preserved verbatim.

  **Stage 2 — Reconstruct.** Walk the typed token stream and emit JSON. When an `UNKNOWN` fragment appears in a value position, **drop it** (do NOT emit a quoted string around it). The reconstructor's contract: the output is a JSON document with the same shape as the input, but every value is a valid JSON value or absent. The original UNKNOWN fragments are surfaced verbatim in a new `removed` field on the result so the user can copy them back.

The existing `recovered` field becomes `removed` (semantic: tokens removed, not tokens recovered). The page's recovered panel re-uses the same field. The `cleaned` field now contains only valid JSON. The `ok` field is now always `true` if the input was at least partially recoverable — there's no "wrap as string" failure mode anymore.

The single tokenizer stays the same idea (one state machine, no re-runs), but it now produces a token list rather than a transformed string. The loop is simpler: tokenize once, reconstruct once. No more "iterate up to 6 times applying strategies."

## 2. Current state analysis

- `src/lib/jsonCleaner.ts` is the pure helper; current behavior is the regex-loop described in §1.
- `src/components/JsonTree.tsx` reads the parsed value and renders it. No behavioral change needed.
- `src/pages/tools/json-cleaner.tsx` displays `repairLog`, `recovered`, etc. The render path is the same — the panel title changes from "N tokens recovered" to "N tokens removed" and the framing shifts from "we wrapped these for you" to "we dropped these — copy them back if you want them."
- `src/components/Layout.tsx` already has the navbar entry from Task 4. No change.
- `migrations/`, `worker.ts`, the rest of the app: untouched.
- The smoke test in `/tmp/sdd-json-smoke.ts` becomes a stronger validation because the new behavior is more disciplined.

## 3. Proposed changes

### 3.1 Rewrite `src/lib/jsonCleaner.ts`

Replace the whole file with a tokenizer-driven compiler. The public API stays the same shape (`cleanJson(input, maxIterations?)` returning a `CleanResult`) but the fields evolve:

```ts
export interface CleanResult {
  /** Always true if the input was at least partially tokenizable. */
  ok: boolean;
  /** A JSON.stringify-equivalent of the clean tree. Always valid JSON. */
  cleaned: string;
  /** The reconstructed JSON tree. May be null if the input was entirely junk. */
  parsed: unknown | null;
  /** Currently always 1 — the tokenize-then-reconstruct pipeline is a single pass. */
  iterations: number;
  /** Human-readable list of drops (e.g. "Removed 1 stray symbol", "Removed 1 unknown token"). */
  repairLog: string[];
  /** Verbatim source fragments that were dropped — the user can copy these back. */
  removed: string[];
}
```

Field renames:
- `recovered` → `removed`. The console contract is clearer: "we removed these tokens, the original text is preserved in this panel."
- `ok` semantically becomes "we produced a clean JSON tree" rather than "we produced a parseable string."

The pages reroute accordingly (see §3.3).

### 3.2 Tokenizer

A single-pass state machine that produces a typed stream:

```ts
type Token =
  | { kind: 'STRING'; value: string }
  | { kind: 'NUMBER'; value: number }
  | { kind: 'TRUE' } | { kind: 'FALSE' } | { kind: 'NULL' }
  | { kind: 'OBJECT_START' } | { kind: 'OBJECT_END' }
  | { kind: 'ARRAY_START' } | { kind: 'ARRAY_END' }
  | { kind: 'COLON' } | { kind: 'COMMA' }
  | { kind: 'EOF' };

type RawToken =
  | Token
  | { kind: 'UNKNOWN'; text: string; reason: string };
```

The state machine tracks: `inString`, `escape`, `inComment`, `inSingleQuoteString`. The unknown channel is populated whenever:

- A word starts with a letter but isn't `true`/`false`/`null` (and isn't valid as a JSON literal).
- A symbol char (e.g. `<`, `=`, `@`) appears outside a string.
- A number token is followed by letters (e.g. `123abc`).
- An unclosed string is encountered — its content is preserved as UNKNOWN with reason `"unclosed string"`.

Each UNKNOWN fragment is the longest contiguous run of "non-JSON tokens" from the current position until the next valid token or structural boundary. The terminal boundaries are: STRING start, NUMBER start, OBJECT_START, ARRAY_START, structural symbols `,`, `:`, `]`, `}`.

### 3.3 Reconstructor

A second walker that takes the token stream and emits JSON:

```ts
function reconstruct(tokens: Token[]): { tree: unknown | null; cleaned: string; drops: string[] }
```

- Respects structural rules: an OBJECT_START must be followed by zero or more `STRING COLON value` pairs, separated by COMMA, and an OBJECT_END. Any structural violation is dropped (the parser is generous: a stray `,` before `}` is dropped).
- The COMMA/COLON/BRACKET balancing is enforced as we emit; malformed sequences are dropped silently.
- Keys that are not strings (numbers, keywords) are coerced to strings when the parser sees them in a key position. (No data loss: the parsed JSON has the stringified form.)
- `UNKNOWN` tokens are NEVER emitted into the output. They're accumulated into `drops` and not converted to strings.

`cleaned` is built incrementally as `JSON.stringify` of the tree, with one exception: when the tree is `null` (no parseable structure), `cleaned` is `"null"` (the literal JSON null). This avoids the corner case where the user pastes `xyz` and gets back an empty string.

### 3.4 UI changes (`src/pages/tools/json-cleaner.tsx`)

Three small adjustments:
- The "recovered" panel becomes the "removed tokens" panel. Title: `N token(s) removed`. Description: "These tokens were dropped from the JSON output. They're preserved verbatim below — copy them back into your input if you want them."
- The "repair log" lines now describe **what was dropped**, not what was fixed. Examples: "Removed 1 unknown token", "Removed 1 stray symbol", "Removed 1 unclosed string".
- The "could not parse" red banner only appears when `ok === false` (which is now: the input was entirely garbage — no tokens recognized at all). The vast majority of inputs will resolve to `ok === true` because the parser extracts whatever valid JSON exists.

### 3.5 Migration of existing tests

The smoke script `/tmp/sdd-json-smoke.ts` (already run during Task 1) needs updates because:
- `recovered` is renamed to `removed`.
- The "wraps as string" property is gone. Test 7 (`<malformed gibberish>`) now expects `parsed.b` to be undefined (the fragment was dropped) and `removed` to contain the fragment.

The smoke remains a useful regression test — it pins the new behavior.

### 3.6 Files changed

- `src/lib/jsonCleaner.ts` — full rewrite. (~250 lines → ~300 lines, slightly bigger because the tokenizer is explicit.)
- `src/pages/tools/json-cleaner.tsx` — small text changes (panel title, banner messaging).
- `/tmp/sdd-json-smoke.ts` and a new file under `scripts/` (`scripts/json-cleaner-smoke.ts`) — updated to match the new contract.

### 3.7 Files NOT changed

- `src/components/JsonTree.tsx` — the renderer doesn't care about the input source.
- `src/components/Layout.tsx` — navbar entry is the same.
- The page-level state machine (input/result/clean/clear) — no behavioral change.
- Everything else in the app.

## 4. Assumptions and decisions

- **No new dependencies.** The tokenizer, reconstructor, and the emitter are all in-house. `JSON.parse` is gone from the pipeline (we don't need it — we build the tree ourselves).
- **One pass, not a loop.** The phase-1 plan proposed a regex-loop with up to 6 iterations. The new compiler is single-pass: tokenize once, reconstruct once. This is simpler and faster, and the loop was a workaround for the regex fragility.
- **Round-trip preservation.** For an input that is already valid JSON, the output equals `JSON.stringify(JSON.parse(input))` (modulo formatting — we emit a compact single-line JSON; the user can prettify it later if needed). The phase-1 plan had a similar contract; we're honoring it.
- **The `attempts` field stays at 1.** Single-pass operation means iterations is always 1. We keep the field for forward compatibility (a future spec might add multi-pass validation).
- **Edge case: input is `null`.** The token for `null` is `NULL`. Reconstructed tree is `null`. `cleaned` is `"null"`. ok is true.
- **Edge case: input is `42`.** The token is `NUMBER(42)`. Reconstructed tree is `42`. `cleaned` is `"42"`. ok is true.
- **Edge case: input is `xyz`.** The tokenizer produces `UNKNOWN("xyz")`. Reconstructed tree is `null`. `cleaned` is `"null"`. ok is false (we couldn't find a single recognizable JSON value). `removed` contains `"xyz"`.
- **Edge case: input is `{"a": 1, "b": <malformed>`.** Tokens: OBJECT_START, STRING("a"), COLON, NUMBER(1), COMMA, STRING("b"), COLON, UNKNOWN("<malformed>"), OBJECT_END. Reconstructed tree: `{ a: 1, b: undefined }` — actually `{ a: 1 }` because UNKNOWN at value position drops the key entirely (consistent with JSON's "missing key" semantics). `removed` contains `"<malformed>"`. ok is true.
- **The "no data lost" contract is preserved.** Every dropped fragment ends up in `removed` with the original substring. The user can copy them back. The UI panel title changes from "recovered" to "removed" but the visual contract is identical.

## 5. Verification steps

After implementation, from a fresh `npm run dev`:

1. **Pure-success baseline**:
   - Open `/tools/json-cleaner`, paste a valid JSON object.
   - Click "Clean". Expect: `ok=true`, repairLog empty, removed empty, tree renders.

2. **Token dropping**:
   - Paste `{"a": 1, "b": <gibberish>, "c": 3}`.
   - Click "Clean". Expect: `ok=true`, repairLog: `["Removed 1 unparseable fragment"]`, `removed: ["<gibberish>"]`, tree shows `{ a: 1, c: 3 }` (the unknown is dropped, the COMMA is normalized away).

3. **Comments and trailing commas**:
   - Paste `{"a": 1, /* hello */ "b": 2,}`.
   - Click "Clean". Expect: ok=true, cleaned parses, tree has `{a:1, b:2}`.

4. **Single quotes**:
   - Paste `{'a': 1}`.
   - Click "Clean". Expect: cleaned is `{"a":1}`, tree parses.

5. **Python literals**:
   - Paste `{"a": True, "b": False, "c": None}`.
   - Click "Clean". Expect: tree parses with `true`/`false`/`null`.

6. **Unclosed strings**:
   - Paste `{"a": "hello`.
   - Click "Clean". The unclosed string content is treated as UNKNOWN (along with surrounding structure). Behavior: cleaned is `null`, ok is false, removed contains `"hello`. The user sees the partial data and copies it back.

7. **Unclosed brackets**:
   - Paste `{"a": [1, 2, 3`.
   - Click "Clean". The reconstructor closes them. Expect: tree has `{a: [1,2,3]}`.

8. **Pure junk**:
   - Paste `xyzqquasijunk`.
   - Click "Clean". Expect: ok=false, removed=['xyzqquasijunk'], cleaned='null'.

9. **No data lost under aggressive drop**:
   - Paste `{"a": 1, "b": <drop me>, "c": 3}`.
   - Click "Clean". Confirm `removed` contains the literal `"<drop me>"` substring verbatim. The user can copy it back.

10. **Workflow + non-functional**:
    - `npm run check` clean.
    - `npm run lint` clean.
    - `npx tsx scripts/check-doc-sync.ts` → 100% OK.
    - One commit per task per AGENTS.md § 6.2.

## 6. Out of scope (deferred)

- Pretty-printing the cleaned JSON. The current spec emits compact JSON; the user can prettify later.
- Schema validation.
- Multiple-document JSON (JSON Lines).
- Comments preserving (i.e. recovering the comments that were stripped). The dropped-fragment pattern applies to non-comment unrecoverable input; comments are intentionally stripped because they're not part of the JSON grammar.

## 7. Rough task order (one commit per task per AGENTS.md § 6.2)

1. **Rewrite `src/lib/jsonCleaner.ts`** with the tokenizer + reconstructor. Field rename: `recovered` → `removed`. Update the smoke script. Verify all 10 scenarios in §5.
2. **Update `src/pages/tools/json-cleaner.tsx`** — panel title, banner messaging, drop the wrap-as-string mental model. Verify in the browser.
3. **AGENTS.md lesson** + final doc-sync green + ff-merge to develop.

Exact change-id: `json-cleaner-compiler` (or maybe `json-cleaner-tokenizer`). The progress is iterative, so the same change-id family is fine. I'll go with `json-cleaner-compiler` because the spec is about the model changing from "fixer" to "compiler."
