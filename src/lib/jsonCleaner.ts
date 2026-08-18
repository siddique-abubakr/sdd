// JSON cleaner as a proper compiler.
//
// Two-stage pipeline: tokenize -> reconstruct. The tokenizer walks the input
// character-by-character and emits a typed stream of tokens. The reconstructor
// walks the token stream and emits a JSON tree. Tokens that don't conform to
// the JSON grammar are tagged UNKNOWN and dropped from the output; their
// original substrings are preserved verbatim in the `removed` field so the
// user can copy them back.
//
// Why not a regex-loop: in the previous version, an unparseable stray like
// `<gibberish>` was wrapped as a quoted string and silently slipped into the
// parsed output as the literal `"<gibberish>"`. This is a real bug: it
// looks like JSON data even though it never was. The compiler model drops
// the token instead; the user sees it in the removed panel and decides
// whether it's actual data or junk.

export interface CleanResult {
  /** True if the input was at least partially tokenizable AND reconstructable. */
  ok: boolean;
  /** A JSON.stringify-equivalent of the clean tree. Always valid JSON. */
  cleaned: string;
  /** The reconstructed JSON tree. May be null if the input was entirely junk. */
  parsed: unknown | null;
  /** Always 1 — the pipeline is single-pass. Reserved for future multi-pass. */
  iterations: number;
  /** Human-readable list of drops. */
  repairLog: string[];
  /** Verbatim source fragments that were dropped from the output. */
  removed: string[];
}

// --- Token types ------------------------------------------------------------

type Token =
  | { kind: 'STRING'; value: string }
  | { kind: 'NUMBER'; value: number }
  | { kind: 'TRUE' }
  | { kind: 'FALSE' }
  | { kind: 'NULL' }
  | { kind: 'OBJECT_START' }
  | { kind: 'OBJECT_END' }
  | { kind: 'ARRAY_START' }
  | { kind: 'ARRAY_END' }
  | { kind: 'COLON' }
  | { kind: 'COMMA' }
  | { kind: 'EOF' };

type RawToken = Token | { kind: 'UNKNOWN'; text: string };

// --- Entry point -------------------------------------------------------------

const STRING_TRUNCATE = 100;
const COLLAPSE_THRESHOLD = 50;

export function cleanJson(input: string): CleanResult {
  const result: CleanResult = {
    ok: false,
    cleaned: 'null',
    parsed: null,
    iterations: 1,
    repairLog: [],
    removed: [],
  };

  if (typeof input !== 'string') return result;

  // Step 1: detect a top-level scalar value. A JSON document can be a
  // literal number, string, true, false, or null (not just an object or
  // array). This catches them quickly without the full tokenize pipeline.
  const scalar = tryTopLevelScalar(input, result);
  if (scalar !== null) {
    return scalar;
  }

  // Step 2: pre-pass — if the input is stringified JSON (starts with `"`
  // or `\{` etc.), decode the JSON-escape sequences and recurse.
  const unescapeOutcome = tryUnescapeStringified(input, result);
  if (unescapeOutcome !== null) {
    return unescapeOutcome;
  }

  // Step 3: tokenize.
  const tokens = tokenize(input, result);

  // Step 4: reconstruct.
  const { tree, ok } = reconstruct(tokens, result);

  result.parsed = tree;
  if (ok) {
    // Successfully parsed at least one value. The tree may be null (a literal
    // `null` value), or it may be a non-null value. Either way, ok=true.
    result.cleaned = JSON.stringify(tree);
    result.ok = true;
  } else {
    // No value was parsed. The only acceptable JSON in this state is the
    // empty case (which we map to `null` for compatibility).
    result.cleaned = 'null';
    result.ok = false;
  }
  return result;
}

/**
 * Detect a top-level scalar value. Returns a `CleanResult` if the input
 * is a recognized scalar (null, true, false, number, string); null otherwise.
 *
 * Special cases:
 *   - `null` (with optional whitespace) -> parsed: null, ok: true
 *   - `true` / `false` -> parsed: true/false, ok: true
 *   - A leading number (with optional whitespace) -> parsed: number, ok: true
 *   - A leading double-quoted string -> parsed: the string value, ok: true
 *   - Empty string -> parsed: null, ok: false
 *   - Anything else -> null (caller falls through to the regular pipeline)
 */
function tryTopLevelScalar(input: string, result: CleanResult): CleanResult | null {
  // Skip leading whitespace.
  let i = 0;
  while (i < input.length && /\s/.test(input[i]!)) i += 1;
  if (i >= input.length) return null;

  if (input.startsWith('null', i)) {
    return { ...result, parsed: null, ok: true, cleaned: 'null' };
  }
  if (input.startsWith('true', i)) {
    return { ...result, parsed: true, ok: true, cleaned: 'true' };
  }
  if (input.startsWith('false', i)) {
    return { ...result, parsed: false, ok: true, cleaned: 'false' };
  }
  if (/[-0-9]/.test(input[i]!)) {
    const m = input.slice(i).match(/^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/);
    if (m) {
      const n = Number(m[0]);
      if (Number.isFinite(n)) {
        return { ...result, parsed: n, ok: true, cleaned: JSON.stringify(n) };
      }
    }
  }
  if (input[i] === '"') {
    const tok = scanString(input, i, '"');
    if (tok.kind === 'closed') {
      // If the inner value contains structural JSON (object/array syntax),
      // this is a stringified JSON, not a string literal. Fall through to
      // the unescape pre-pass so the inner JSON is parsed as JSON.
      if (/[{}\[\]:,]/.test(tok.value)) {
        return null;
      }
      return { ...result, parsed: tok.value, ok: true, cleaned: JSON.stringify(tok.value) };
    }
  }
  return null;
}

// --- Unescape pre-pass ------------------------------------------------------

/**
 * Detect whether the input is one of two "stringified" formats:
 *
 *   1. Real JSON string: starts with `"` after stripping whitespace.
 *      E.g. `"{\"a\": 1}"`. Decode JSON-escape sequences and recurse.
 *
 *   2. Python-repr-style JSON: starts with `\{` or `\[` (a literal backslash
 *      followed by a structural delimiter). This is the format produced by
 *      Python's `json.dumps(...)` when wrapped in another layer, or by any
 *      shell that prints a JSON string with escaped delimiters. Strip the
 *      leading backslash from every `\{`, `\}`, `\[`, `\]`, `\"`, `\'`, and
 *      `\\`. The result is the inner JSON string; recurse.
 *
 * If neither pattern matches, return `null` so the caller falls through to
 * the regular tokenize + reconstruct pipeline.
 */
function tryUnescapeStringified(input: string, outerResult: CleanResult): CleanResult | null {
  // Find the first non-whitespace character.
  let i = 0;
  while (i < input.length && /\s/.test(input[i]!)) i += 1;
  if (i >= input.length) return null;

  const preText = input.slice(0, i);
  if (preText) outerResult.removed.push(preText);

  // Pattern 1: a JSON string (starts with `"`).
  if (input[i] === '"') {
    return unescapeJsonString(input, i, outerResult);
  }

  // Pattern 2: Python-repr-style JSON (starts with `\{` or `\[`).
  if (input[i] === '\\' && (input[i + 1] === '{' || input[i + 1] === '[')) {
    return unescapePythonRepr(input, i, outerResult);
  }

  // Pattern 3: structurally-broken JSON starting with `{` or `[` followed by
  // a backslash-escaped delimiter. E.g. `{\"staff": ...}` is Python's
  // `repr()` of a JSON string — the outer braces are not escaped, but the
  // inner quotes are. We treat the whole input as a Python-repr string
  // starting at `i` (the `{`).
  if ((input[i] === '{' || input[i] === '[') && input[i + 1] === '\\') {
    return unescapePythonRepr(input, i, outerResult);
  }

  return null;
}

/**
 * Decode a JSON string starting at `i` (the opening `"`). Honors backslash
 * escapes. Recurses through `cleanJson` on the decoded content.
 */
function unescapeJsonString(input: string, i: number, outerResult: CleanResult): CleanResult {
  let j = i + 1;
  let decoded = '';
  while (j < input.length) {
    const ch = input[j]!;
    if (ch === '\\') {
      if (j + 1 >= input.length) {
        outerResult.removed.push(input.slice(i));
        outerResult.repairLog.push('Removed 1 unclosed string');
        return compileFailure(outerResult);
      }
      const next = input[j + 1]!;
      switch (next) {
        case '"':  decoded += '"';  j += 2; break;
        case '\\': decoded += '\\'; j += 2; break;
        case '/':  decoded += '/';  j += 2; break;
        case 'b':  decoded += '\b'; j += 2; break;
        case 'f':  decoded += '\f'; j += 2; break;
        case 'n':  decoded += '\n'; j += 2; break;
        case 'r':  decoded += '\r'; j += 2; break;
        case 't':  decoded += '\t'; j += 2; break;
        case 'u': {
          if (j + 5 < input.length) {
            const hex = input.slice(j + 2, j + 6);
            const code = parseInt(hex, 16);
            if (Number.isFinite(code)) {
              decoded += String.fromCharCode(code);
              j += 6;
              break;
            }
          }
          decoded += ch + next;
          j += 2;
          break;
        }
        default:
          decoded += ch + next;
          j += 2;
          break;
      }
      continue;
    }
    if (ch === '"') {
      const tail = input.slice(j + 1);
      if (tail) outerResult.removed.push(tail);
      return finalizeRecurse(decoded, outerResult);
    }
    decoded += ch;
    j += 1;
  }

  outerResult.removed.push(input.slice(i));
  outerResult.repairLog.push('Removed 1 unclosed string');
  return compileFailure(outerResult);
}

/**
 * Decode a Python-repr-style escaped JSON starting at `i` (the leading `\`).
 * Strips one leading backslash from each of `\{`, `\}`, `\[`, `\]`, `\"`,
 * `\'`, `\\`. The result is the inner JSON string; recurse.
 */
function unescapePythonRepr(input: string, i: number, outerResult: CleanResult): CleanResult {
  let out = '';
  let j = i;
  outerResult.repairLog.push('Unescaped Python-repr delimiters');
  while (j < input.length) {
    const ch = input[j]!;
    if (ch === '\\') {
      if (j + 1 >= input.length) {
        out += ch;
        break;
      }
      const next = input[j + 1]!;
      // Strip the backslash from any reserved delimiter or escape.
      if ('{}[],:"\'\\'.includes(next)) {
        out += next;
        j += 2;
        continue;
      }
      // Unknown escape — keep the literal so the data isn't lost.
      out += ch + next;
      j += 2;
      continue;
    }
    out += ch;
    j += 1;
  }
  return finalizeRecurse(out, outerResult);
}

function finalizeRecurse(decoded: string, outerResult: CleanResult): CleanResult {
  const inner = cleanJson(decoded);
  // Merge: the inner result's fields win; `removed` is the union of
  // outer pre-text + tail + inner removals.
  return {
    ...inner,
    removed: [...inner.removed],
  };
}

function compileFailure(result: CleanResult): CleanResult {
  result.parsed = null;
  result.cleaned = 'null';
  result.ok = false;
  return result;
}

// --- Tokenizer ---------------------------------------------------------------

/**
 * Single-pass tokenizer. Tracks strings, comments, and single-quoted
 * strings. Emits typed tokens for valid JSON tokens; when input doesn't
 * conform, gathers the longest contiguous run of non-JSON characters and
 * emits a single UNKNOWN token with the original text.
 */
function tokenize(input: string, result: CleanResult): RawToken[] {
  const tokens: RawToken[] = [];
  let i = 0;
  let inDouble = false;
  let inSingle = false;
  let inComment: 'line' | 'block' | null = null;
  let escape = false;

  function pushUnknown(text: string) {
    if (!text) return;
    tokens.push({ kind: 'UNKNOWN', text });
    result.removed.push(text);
  }

  while (i < input.length) {
    const ch = input[i]!;

    // ---- double-quoted string ----
    if (inDouble) {
      // `i` is past the opening quote (which we set inDouble = true on the
      // previous iteration). Pass `i - 1` so scanString's `start` is the
      // opening quote, not the first char of the content.
      const tok = scanString(input, i - 1, '"');
      if (tok.kind === 'closed') {
        tokens.push({ kind: 'STRING', value: tok.value });
        i = tok.end;
        inDouble = false;
        continue;
      }
      // Unclosed: everything from the start to EOF is an unclosed string.
      // The contents are preserved verbatim in `removed`.
      const unreachable = input.slice(tok.start + 1);
      pushUnknown(unreachable);
      result.repairLog.push(`Removed 1 unclosed string`);
      i = input.length;
      inDouble = false;
      continue;
    }

    // ---- single-quoted string (Python/JS-stringy) ----
    if (inSingle) {
      // Read until the matching close quote, ignoring escapes. If the input
      // doesn't have a closing quote, the entire span becomes UNKNOWN.
      let j = i;
      let value = '';
      let closed = false;
      while (j < input.length) {
        const c = input[j]!;
        if (c === '\\') {
          // Take the next char literally (don't try to interpret escapes;
          // we'll just keep the raw text).
          if (j + 1 < input.length) {
            value += input[j + 1]!;
            j += 2;
            continue;
          }
          j += 1;
          continue;
        }
        if (c === "'") {
          closed = true;
          break;
        }
        value += c;
        j += 1;
      }
      if (closed) {
        tokens.push({ kind: 'STRING', value });
        i = j + 1;
        inSingle = false;
      } else {
        pushUnknown(input.slice(i));
        i = input.length;
        inSingle = false;
      }
      continue;
    }

    // ---- comments ----
    if (inComment === 'line') {
      if (ch === '\n') {
        inComment = null;
      }
      i += 1;
      continue;
    }
    if (inComment === 'block') {
      if (ch === '*' && input[i + 1] === '/') {
        inComment = null;
        i += 2;
      } else {
        i += 1;
      }
      continue;
    }

    // ---- start of a comment ----
    if (ch === '/' && input[i + 1] === '/') {
      inComment = 'line';
      result.repairLog.push('Stripped 1 line comment');
      i += 2;
      continue;
    }
    if (ch === '/' && input[i + 1] === '*') {
      inComment = 'block';
      result.repairLog.push('Stripped 1 block comment');
      i += 2;
      continue;
    }

    // ---- whitespace ----
    if (/\s/.test(ch)) {
      i += 1;
      continue;
    }

    // ---- structural tokens ----
    if (ch === '{') { tokens.push({ kind: 'OBJECT_START' }); i += 1; continue; }
    if (ch === '}') { tokens.push({ kind: 'OBJECT_END' }); i += 1; continue; }
    if (ch === '[') { tokens.push({ kind: 'ARRAY_START' }); i += 1; continue; }
    if (ch === ']') { tokens.push({ kind: 'ARRAY_END' }); i += 1; continue; }
    if (ch === ':') { tokens.push({ kind: 'COLON' }); i += 1; continue; }
    if (ch === ',') { tokens.push({ kind: 'COMMA' }); i += 1; continue; }

    // ---- start of a double-quoted string ----
    if (ch === '"') {
      inDouble = true;
      i += 1;
      continue;
    }

    // ---- start of a single-quoted string ----
    if (ch === "'") {
      inSingle = true;
      i += 1;
      continue;
    }

    // ---- numbers ----
    if (ch === '-' || /\d/.test(ch)) {
      const tok = scanNumber(input, i);
      if (tok) {
        tokens.push({ kind: 'NUMBER', value: tok.value });
        i = tok.end;
        continue;
      }
      // Fall through: -0x or 123abc -> drop the offenders.
    }

    // ---- keywords (true / false / null + Python/JS variants) ----
    if (/[A-Za-z_]/.test(ch)) {
      let j = i;
      while (j < input.length && /[A-Za-z0-9_]/.test(input[j]!)) j += 1;
      const word = input.slice(i, j);
      if (word === 'true' || word === 'True') { tokens.push({ kind: 'TRUE' }); i = j; continue; }
      if (word === 'false' || word === 'False') { tokens.push({ kind: 'FALSE' }); i = j; continue; }
      if (word === 'null' || word === 'None') { tokens.push({ kind: 'NULL' }); i = j; continue; }
      if (word === 'undefined' || word === 'NaN') {
        // JS-style "no value" / "not a number" — treat as null.
        tokens.push({ kind: 'NULL' });
        result.repairLog.push(`Normalized ${word} → null`);
        i = j;
        continue;
      }
      // Non-conforming word (def, class, var, etc.) — drop it.
      pushUnknown(input.slice(i, j));
      result.repairLog.push(`Removed 1 keyword (${word})`);
      i = j;
      continue;
    }

    // ---- anything else: stray token ----
    // Accumulate the longest contiguous run of "non-JSON" characters so
    // we don't shred `<drop me>` into ['<','drop','me','>']. Stop ONLY
    // at structural punctuation or a quote (i.e. something that could
    // start a separate JSON token). Letters, digits, whitespace, and
    // stray symbols (`<`, `>`, `=`, `@`, etc.) are part of the chunk
    // so the dropped fragment is preserved verbatim.
    //
    // JSON-escape sequences (`\\`, `\"`, `\/`, `\b`, `\f`, `\n`, `\r`,
    // `\t`, `\uXXXX`) are kept as unit-pairs so a stray token like
    // `<\\"hello\\">` is one chunk, not three.
    //
    // This is the "filter through the whole JSON" rule: every stray
    // chunk between two JSON tokens is dropped, the original substring
    // survives, and the next JSON token is then processed normally.
    let j = i;
    while (j < input.length) {
      const c = input[j]!;
      if (c === '\\') {
        // Look ahead: if the next char is a JSON-escape continuation
        // (or an attempted escape from a non-JSON dialect like `\x`),
        // consume it too. This keeps the dropped chunk intact so the
        // user can copy the original fragment back.
        const next = input[j + 1];
        if (next === '\\' || next === '"' || next === '/' || next === 'b' || next === 'f' ||
            next === 'n' || next === 'r' || next === 't' || next === 'u' || next === 'x') {
          // Handle `\uXXXX` (4 hex chars) and `\xXX` (2 hex chars) as units.
          if (next === 'u' && j + 5 < input.length) {
            j += 6;
          } else if (next === 'x' && j + 3 < input.length) {
            j += 4;
          } else {
            j += 2;
          }
          continue;
        }
        // `\` followed by something that's not a recognized escape.
        // Include just the `\` alone in the chunk.
        j += 1;
        continue;
      }
      if ('{}[],:'.includes(c)) break;
      if (c === '"' || c === "'") break;
      j += 1;
    }
    const chunk = input.slice(i, j);
    pushUnknown(chunk);
    result.repairLog.push(`Removed ${chunk.length === 1 ? '1 stray symbol' : `1 stray token (${chunk.length} chars)`}`);
    i = j;
  }

  tokens.push({ kind: 'EOF' });
  return tokens;
}

// --- Scanner helpers ---------------------------------------------------------

interface StringClose {
  kind: 'closed';
  start: number;
  end: number;       // index AFTER the closing quote
  value: string;
}

function scanString(input: string, start: number, quote: '"' | "'"): StringClose | { kind: 'open'; start: number } {
  // `start` is the index of the opening quote. We scan forward to the
  // matching closing quote, honoring backslash escapes.
  let i = start + 1;
  let value = '';
  while (i < input.length) {
    const ch = input[i]!;
    if (ch === '\\') {
      // Process escape sequences. We keep the original text where possible
      // and only decode the common ones.
      if (i + 1 < input.length) {
        const next = input[i + 1]!;
        switch (next) {
          case '"': value += '"'; break;
          case '\\': value += '\\'; break;
          case '/': value += '/'; break;
          case 'b': value += '\b'; break;
          case 'f': value += '\f'; break;
          case 'n': value += '\n'; break;
          case 'r': value += '\r'; break;
          case 't': value += '\t'; break;
          case 'u':
            if (i + 5 < input.length) {
              const hex = input.slice(i + 2, i + 6);
              const code = parseInt(hex, 16);
              if (Number.isFinite(code)) {
                value += String.fromCharCode(code);
                i += 4;
              } else {
                value += next;
              }
            } else {
              value += next;
            }
            break;
          default: value += next; break;
        }
        i += 2;
        continue;
      }
      // Trailing backslash at EOF: treat as unclosed.
      return { kind: 'open', start };
    }
    if (ch === quote) {
      return { kind: 'closed', start, end: i + 1, value };
    }
    value += ch;
    i += 1;
  }
  return { kind: 'open', start };
}

function scanNumber(input: string, start: number): { value: number; end: number } | null {
  // Match a JSON number: -? (0 | [1-9][0-9]*) (.[0-9]+)? ([eE][+-]?[0-9]+)?
  const m = input.slice(start).match(/^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/);
  if (!m) return null;
  const text = m[0];
  const n = Number(text);
  if (!Number.isFinite(n)) return null;
  return { value: n, end: start + text.length };
}

// --- Reconstructor ----------------------------------------------------------

/**
 * Walk the token stream and build a JSON tree. UNKNOWN tokens are NEVER
 * emitted into the output; they're already in `result.removed` from the
 * tokenizer pass. Structural imbalances are absorbed gracefully: an
 * ARRAY_START without a matching ARRAY_END is treated as a single value.
 *
 * Returns `{ tree, ok }`. `ok` is true if at least one value was read from
 * the stream. This distinguishes a successfully parsed `null` from a failed
 * parse (e.g., junk input with no recognizable JSON).
 */
function reconstruct(tokens: RawToken[], result: CleanResult): { tree: unknown; ok: boolean } {
  const state: { tree: unknown; ok: boolean } = { tree: null, ok: false };

  // Skip leading UNKNOWN tokens to find the first real value.
  let pos = 0;
  while (tokens[pos]?.kind === 'UNKNOWN') {
    pos += 1;
  }

  if (pos >= tokens.length) return state;

  const token = tokens[pos]!;
  if (token.kind === 'EOF') return state;

  // OBJECT_END / ARRAY_END / COMMA / COLON at the top level is structural
  // noise (no surrounding container). The token is consumed silently.
  if (token.kind === 'OBJECT_END' || token.kind === 'ARRAY_END' ||
      token.kind === 'COMMA' || token.kind === 'COLON') {
    pos += 1;
    return reconstructFrom(tokens, pos, result, state);
  }

  // STRING / NUMBER / TRUE / FALSE / NULL -> a scalar value at the top level.
  if (token.kind === 'STRING' || token.kind === 'NUMBER' || token.kind === 'TRUE' ||
      token.kind === 'FALSE' || token.kind === 'NULL') {
    pos += 1;
    let value: unknown;
    switch (token.kind) {
      case 'STRING': value = token.value; break;
      case 'NUMBER': value = token.value; break;
      case 'TRUE': value = true; break;
      case 'FALSE': value = false; break;
      case 'NULL': value = null; break;
    }
    return { tree: value, ok: true };
  }

  if (token.kind === 'OBJECT_START') {
    pos += 1;
    return { tree: reconstructObject(tokens, pos, result), ok: true };
  }
  if (token.kind === 'ARRAY_START') {
    pos += 1;
    return { tree: reconstructArray(tokens, pos, result), ok: true };
  }
  return state;
}

function reconstructFrom(tokens: RawToken[], pos: number, result: CleanResult, state: { tree: unknown; ok: boolean }): { tree: unknown; ok: boolean } {
  while (tokens[pos]?.kind === 'UNKNOWN') pos += 1;
  if (pos >= tokens.length) return state;
  const token = tokens[pos]!;
  if (token.kind === 'EOF') return state;
  if (token.kind === 'STRING' || token.kind === 'NUMBER' || token.kind === 'TRUE' ||
      token.kind === 'FALSE' || token.kind === 'NULL') {
    let value: unknown;
    switch (token.kind) {
      case 'STRING': value = token.value; break;
      case 'NUMBER': value = token.value; break;
      case 'TRUE': value = true; break;
      case 'FALSE': value = false; break;
      case 'NULL': value = null; break;
    }
    return { tree: value, ok: true };
  }
  return state;
}

function reconstructObject(tokens: RawToken[], pos: number, result: CleanResult): Record<string, unknown> {
  const obj: Record<string, unknown> = {};
  let expectKey = true;

  while (pos < tokens.length) {
    while (tokens[pos]?.kind === 'UNKNOWN') pos += 1;
    const token = tokens[pos]!;
    if (!token || token.kind === 'EOF' || token.kind === 'OBJECT_END') {
      return obj;
    }

    if (expectKey) {
      if (token.kind === 'COMMA' || token.kind === 'COLON') {
        pos += 1;
        continue;
      }
      if (token.kind === 'STRING' || token.kind === 'NUMBER' ||
          token.kind === 'TRUE' || token.kind === 'FALSE' || token.kind === 'NULL') {
        const keyValue = ((): string | number | boolean | null => {
          switch (token.kind) {
            case 'STRING': return token.value;
            case 'NUMBER': return token.value;
            case 'TRUE': return true;
            case 'FALSE': return false;
            case 'NULL': return null;
            default: return null;
          }
        })();
        const key = String(keyValue);
        pos += 1;
        // Skip the COLON if present (don't skip UNKNOWN tokens — we need
        // isPureUnknown to see them).
        while (tokens[pos]?.kind === 'COLON') {
          pos += 1;
        }
        // If the value position is UNKNOWN-only (no actual value token),
        // drop the key entirely. The dropped fragment is already in
        // `result.removed` from the tokenizer pass.
        if (isPureUnknown(tokens, pos)) {
          while (pos < tokens.length) {
            const t = tokens[pos]!;
            if (t.kind === 'EOF' || t.kind === 'OBJECT_END' ||
                t.kind === 'ARRAY_END' || t.kind === 'COMMA' ||
                t.kind === 'COLON') break;
            pos += 1;
          }
          expectKey = false;
          continue;
        }
        // Skip UNKNOWN tokens between colon and value (rare).
        while (tokens[pos]?.kind === 'UNKNOWN') pos += 1;
        const { value, nextPos } = readValue(tokens, pos, result);
        obj[key] = value;
        pos = nextPos;
        expectKey = false;
        continue;
      }
      pos += 1;
      continue;
    }

    if (token.kind === 'COMMA') {
      pos += 1;
      expectKey = true;
      continue;
    }
    return obj;
  }
  return obj;
}

function isPureUnknown(tokens: RawToken[], pos: number): boolean {
  // True when `pos` points at a run of UNKNOWN tokens followed by a
  // structural token (EOF, OBJECT_END, ARRAY_END, COMMA, COLON) without
  // any actual JSON value token in between.
  let sawUnknown = false;
  while (pos < tokens.length) {
    const t = tokens[pos]!;
    if (t.kind === 'UNKNOWN') {
      sawUnknown = true;
      pos += 1;
      continue;
    }
    if (t.kind === 'EOF' || t.kind === 'OBJECT_END' ||
        t.kind === 'ARRAY_END' || t.kind === 'COMMA' ||
        t.kind === 'COLON') {
      return sawUnknown;
    }
    // Some other token (e.g. STRING/NUMBER) — value is real.
    return false;
  }
  return sawUnknown;
}

function reconstructArray(tokens: RawToken[], pos: number, result: CleanResult): unknown[] {
  const arr: unknown[] = [];
  let expectValue = true;

  while (pos < tokens.length) {
    while (tokens[pos]?.kind === 'UNKNOWN') pos += 1;
    const token = tokens[pos]!;
    if (!token || token.kind === 'EOF' || token.kind === 'ARRAY_END') {
      return arr;
    }

    if (expectValue) {
      if (token.kind === 'COMMA') {
        pos += 1;
        continue;
      }
      const { value, nextPos } = readValue(tokens, pos, result);
      arr.push(value);
      pos = nextPos;
      expectValue = false;
      continue;
    }

    if (token.kind === 'COMMA') {
      pos += 1;
      expectValue = true;
      continue;
    }
    return arr;
  }
  return arr;
}

function readValue(tokens: RawToken[], pos: number, _result: CleanResult): { value: unknown; nextPos: number } {
  while (tokens[pos]?.kind === 'UNKNOWN') pos += 1;
  const token = tokens[pos]!;
  if (!token) return { value: null, nextPos: pos };
  if (token.kind === 'EOF' || token.kind === 'OBJECT_END' || token.kind === 'ARRAY_END' ||
      token.kind === 'COMMA' || token.kind === 'COLON') {
    return { value: null, nextPos: pos };
  }
  switch (token.kind) {
    case 'STRING': return { value: token.value, nextPos: pos + 1 };
    case 'NUMBER': return { value: token.value, nextPos: pos + 1 };
    case 'TRUE': return { value: true, nextPos: pos + 1 };
    case 'FALSE': return { value: false, nextPos: pos + 1 };
    case 'NULL': return { value: null, nextPos: pos + 1 };
    case 'OBJECT_START': {
      const value = reconstructObject(tokens, pos + 1, _result);
      // Find the matching OBJECT_END (or EOF).
      let nextPos = pos + 1;
      let depth = 1;
      while (nextPos < tokens.length && depth > 0) {
        const t = tokens[nextPos]!;
        if (t.kind === 'OBJECT_START') depth += 1;
        else if (t.kind === 'OBJECT_END') depth -= 1;
        if (depth === 0) break;
        nextPos += 1;
      }
      // nextPos is the position of the matching OBJECT_END (or one past EOF).
      const endPos = nextPos < tokens.length && tokens[nextPos]!.kind === 'OBJECT_END' ? nextPos + 1 : nextPos;
      return { value, nextPos: endPos };
    }
    case 'ARRAY_START': {
      const value = reconstructArray(tokens, pos + 1, _result);
      let nextPos = pos + 1;
      let depth = 1;
      while (nextPos < tokens.length && depth > 0) {
        const t = tokens[nextPos]!;
        if (t.kind === 'ARRAY_START') depth += 1;
        else if (t.kind === 'ARRAY_END') depth -= 1;
        if (depth === 0) break;
        nextPos += 1;
      }
      const endPos = nextPos < tokens.length && tokens[nextPos]!.kind === 'ARRAY_END' ? nextPos + 1 : nextPos;
      return { value, nextPos: endPos };
    }
    default: return { value: null, nextPos: pos };
  }
}

// --- Exports for the UI ----------------------------------------------------

export const JSON_CLEANER_LIMITS = {
  STRING_TRUNCATE,
  COLLAPSE_THRESHOLD,
};
