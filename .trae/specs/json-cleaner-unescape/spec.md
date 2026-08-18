# JSON cleaner unescape pre-pass — Spec

## Why

The current JSON cleaner compiler (shipped in `json-cleaner-compiler`) works on raw JSON. The user's test case (`test.json`) is a **stringified JSON** — the file content is a JSON-encoded string that itself contains JSON. The compiler currently treats the leading `\` as a stray symbol and the inner content as an unclosed string, dropping everything into `removed`. The output is `{}`. The user wants this to be robust enough to handle the test.json without an LLM. This spec adds an unescape pre-pass that detects stringified JSON, decodes the JSON-escape sequences, and recurses through the existing compiler.

## What Changes

- **`src/lib/jsonCleaner.ts`** — add an unescape pre-pass to `cleanJson(input)`. If the input starts with `"` (after stripping whitespace), the compiler treats the entire content as a JSON string and decodes the JSON-escape sequences (`\\` → `\`, `\"` → `"`, `\/` → `/`, `\n`, `\r`, `\t`, `\b`, `\f`, `\uXXXX` → unicode code points). The decoded content is then run through the existing compiler. The result is the inner compiler's result; the recursion is transparent to the caller. The tokenizer's stray-token branch learns to handle `\\` and `\"` as unit-pairs so they don't get shredded.
- **`scripts/test-json-cleaner.ts`** — new file. Loads `test.json` from the repo root and runs `cleanJson` on it. Asserts the tree has the expected structure (`staff`, `attachments`, `rubric` with `criterias` array of at least 24 items, each with the expected fields). This is the **acceptance test** for the new compiler.
- **`scripts/json-cleaner-smoke.ts`** — add scenario for the stringified-JSON case (e.g., the existing `"{\"a\": 1, \"b\": [2, 3]}"` shape).
- **`AGENTS.md` § 5** — append a dated lesson on the unescape pre-pass pattern.

## Impact

- Affected specs: `json-cleaner-compiler` (the previous spec). The new compiler builds on it; this is a follow-up.
- Affected code:
  - `src/lib/jsonCleaner.ts` (add pre-pass + tokenizer tweak)
  - `scripts/test-json-cleaner.ts` (new)
  - `scripts/json-cleaner-smoke.ts` (add a scenario)
  - `AGENTS.md` (lesson entry)
- External systems: none.

## ADDED Requirements

### Requirement: `cleanJson` handles stringified JSON via an unescape pre-pass

`src/lib/jsonCleaner.ts`'s `cleanJson(input)` MUST detect whether the input is a stringified JSON (i.e. starts with `"` after stripping leading whitespace) and, if so, decode the JSON-escape sequences before running the existing tokenizer + reconstructor pipeline. The decoding handler MUST support the standard JSON escape sequences: `\\` → `\`, `\"` → `"`, `\/` → `/`, `\n`, `\r`, `\t`, `\b`, `\f`, and `\uXXXX` (where `XXXX` is a 4-digit hex code; if the code is not a valid hex, the literal `\uXXXX` is preserved). The decoded content is then run through `cleanJson` recursively. The recursion is transparent: the result has the same `CleanResult` shape regardless of how many layers of stringification were unwrapped.

#### Scenario: Already-raw JSON skips the pre-pass
- **WHEN** `cleanJson('{"a": 1, "b": [2, 3]}')` is called
- **THEN** the pre-pass detects the input does NOT start with a `"` and runs the existing tokenizer + reconstructor directly. The result is identical to the pre-spec behavior.

#### Scenario: Stringified JSON is decoded and parsed
- **WHEN** `cleanJson('"{\\\"a\\\": 1, \\\"b\\\": [2, 3]}"')` is called (i.e. the input is the JSON string `"{\"a\": 1, \"b\": [2, 3]}"`)
- **THEN** the pre-pass decodes the JSON-escape sequences and recurses. The result is `parsed = { a: 1, b: [2, 3] }`, `cleaned` is valid JSON, `ok = true`.

#### Scenario: The full test.json file is parsed
- **WHEN** `cleanJson(test.json)` is called (the file content is `{\"staff\": {}, \"attachments\": [], \"rubric\": {"scoring_method": "manual", "criterias": [...]}}`)
- **THEN** the pre-pass decodes the outer string and the inner raw JSON is parsed. The tree has the keys `staff`, `attachments`, `rubric`, with `rubric.criterias` being an array of 24+ items.

#### Scenario: Stray tokens in the unescape layer are surfaced
- **WHEN** the input is a stringified JSON with stray tokens (e.g., `<garbage>` inserted between the unescaped contents)
- **THEN** the stray tokens are surfaced in `removed[]` with the original substring verbatim, and the rest of the tree is intact.

### Requirement: Tokenizer's stray-token branch treats `\\` and `\"` as unit-pairs

The stray-token branch in the tokenizer MUST consume `\\` and `\"` as one 2-character chunk instead of separating them into two drops. This prevents the unescape layer from producing spurious "removed" entries for every escape in the input.

#### Scenario: A backslash-quote pair inside a stray token is one chunk
- **WHEN** the input contains a stray token with `\\` followed by `"` (e.g., `<\\"hello\\">`)
- **THEN** the entire `<\\"hello\\">` is dropped as a single chunk, not split into `<\\`, `"hello\\`, `">`.

## MODIFIED Requirements

### Requirement: `CleanResult` shape unchanged

The `CleanResult` interface is unchanged. The unescape pre-pass is a transparent recursion; the user sees the same fields (`ok`, `cleaned`, `parsed`, `iterations`, `repairLog`, `removed`) regardless of whether the input was raw or stringified. `iterations` is still the inner compiler's count (typically 1).

### Requirement: `scripts/json-cleaner-smoke.ts` gains a stringified-JSON scenario

The smoke script adds a scenario that:
- Calls `cleanJson` with a stringified JSON input.
- Asserts the result has the expected `parsed` and `cleaned` fields.
- Asserts the result round-trips (`JSON.parse(cleaned)` returns the same tree).

## REMOVED Requirements

None.

## Non-Goals (v1)

- Multi-level nested stringification (e.g., `"{...}"` where the inner is itself stringified). The plan is single-pass at the unescape layer; multiple layers require the user to click "Clean" multiple times.
- Detection of other quote styles (e.g., `'`-quoted strings, Python/JS string literals).
- Schema-aware cleaning (e.g., "this is a rubric JSON — enforce the schema").
- The full LLM alternative. The compiler is the deterministic floor; the LLM is the pragmatic ceiling on rare cases.
- Streaming or chunked parsing of very large inputs. The compiler handles the input in-memory; ~38 KB test.json is well within the limit.
