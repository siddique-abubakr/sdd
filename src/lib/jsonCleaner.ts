// Pure, deterministic JSON repair loop.
//
// Take any string (well-formed, partially-formed, or junk) and try hard to
// produce a valid JSON.parse-able output. The function is total: it always
// returns a CleanResult. The `ok` flag indicates whether the final parse
// succeeded; `repaired` lists every fragment that was wrapped or replaced
// (so the UI can show the user what was lost).
//
// The repair loop runs the strategies in order, then retries parsing. If the
// parse succeeds on the first try, the loop short-circuits to 1 iteration
// with an empty repairLog. Otherwise each iteration tries more strategies.
// The loop is bounded by `maxIterations` (default 6) to keep the worst case
// fast for adversarial input.

export interface CleanResult {
  /** true if the final parse succeeded. */
  ok: boolean;
  /** The cleaned JSON string. May be partial if `ok` is false. */
  cleaned: string;
  /** The parsed JSON, or null if every parse attempt failed. */
  parsed: unknown | null;
  /** How many fix-and-reparse loops we ran. Always >= 1. */
  iterations: number;
  /** Human-readable list of changes, in order. */
  repairLog: string[];
  /** Tokens we had to wrap or skip because they couldn't be coerced. */
  recovered: string[];
}

const DEFAULT_MAX_ITERATIONS = 6;
const STRING_TRUNCATE = 100;
const COLLAPSE_THRESHOLD = 50;

// --- Entry point -----------------------------------------------------------

export function cleanJson(input: string, maxIterations = DEFAULT_MAX_ITERATIONS): CleanResult {
  const repairLog: string[] = [];
  const recovered: string[] = [];

  if (typeof input !== 'string') {
    return { ok: false, cleaned: '', parsed: null, iterations: 1, repairLog, recovered };
  }

  let current = input;
  let lastIteration = 0;

  // Iteration 1 includes the original parse attempt: if it succeeds, we
  // return immediately. Otherwise we apply all strategies and try again.
  for (let i = 1; i <= maxIterations; i += 1) {
    lastIteration = i;
    // Strategy 1: trim BOM + leading whitespace.
    if (i === 1) {
      const before = current;
      current = stripBom(current);
      current = current.trim();
      if (current !== before) {
        repairLog.push('Trimmed BOM + leading whitespace');
      }
    }

    // Try to parse as-is.
    const direct = tryParse(current);
    if (direct.ok) {
      return {
        ok: true,
        cleaned: current,
        parsed: direct.value,
        iterations: i,
        repairLog,
        recovered,
      };
    }

    // Apply the remaining strategies in order. Each strategy logs a single
    // human-readable entry if it changed anything.
    let touched = false;

    // Strategy 2: strip JS-style comments.
    {
      const before = current;
      current = stripComments(current);
      if (current !== before) {
        const removed = countCommentsRemoved(before, current);
        repairLog.push(`Stripped ${removed} comment${removed === 1 ? '' : 's'}`);
        touched = true;
      }
    }

    // Strategy 3: remove trailing commas.
    {
      const before = current;
      current = removeTrailingCommas(current);
      if (current !== before) {
        const removed = countCommasRemoved(before, current);
        repairLog.push(`Removed ${removed} trailing comma${removed === 1 ? '' : 's'}`);
        touched = true;
      }
    }

    // Strategy 4: smart-quote single-quoted strings.
    {
      const before = current;
      current = smartQuoteSingleQuotes(current);
      if (current !== before) {
        repairLog.push('Converted single-quoted strings to double-quoted');
        touched = true;
      }
    }

    // Strategy 5: normalize Python / JS literals.
    {
      const before = current;
      current = normalizeLiterals(current);
      if (current !== before) {
        const changed = (before === current) ? 0 : (current.match(/true|false|null/g)?.length ?? 0);
        if (changed > 0) {
          repairLog.push(`Normalized ${changed} non-JSON literal${changed === 1 ? '' : 's'}`);
          touched = true;
        }
      }
    }

    // Strategy 6: close unclosed quotes/brackets/braces.
    {
      const before = current;
      current = balanceDelimiters(current);
      if (current !== before) {
        const fragments = describeUnclosed(before, current);
        repairLog.push(`Closed ${fragments}`);
        touched = true;
      }
    }

    // Strategy 7: wrap unparseable fragments as quoted strings.
    {
      const before = current;
      current = wrapUnparseableFragments(current, recovered);
      if (current !== before) {
        const wrapped = recovered.length;
        if (wrapped > 0) {
          repairLog.push(`Wrapped ${wrapped} unparseable fragment${wrapped === 1 ? '' : 's'} as strings`);
          touched = true;
        }
      }
    }

    // Try to parse again.
    const retried = tryParse(current);
    if (retried.ok) {
      return {
        ok: true,
        cleaned: current,
        parsed: retried.value,
        iterations: i,
        repairLog,
        recovered,
      };
    }

    // No strategy changed anything this iteration. Break to avoid an infinite
    // loop on the same input.
    if (!touched) {
      break;
    }
  }

  // Could not parse. Return what we have plus everything we recovered.
  // The loop may have exited early via `break` (no progress was made);
  // report the iteration count at the point of exit, not the upper bound.
  return {
    ok: false,
    cleaned: current,
    parsed: null,
    iterations: lastIteration,
    repairLog,
    recovered,
  };
}

// --- Strategies -------------------------------------------------------------

function stripBom(s: string): string {
  return s.charCodeAt(0) === 0xfeff ? s.slice(1) : s;
}

function stripComments(input: string): string {
  // Strip `// ...` until newline, and `/* ... */` blocks. We do NOT strip
  // comments inside string literals — they are skipped by the quote-detection
  // loop in the tokenizer below.
  let out = '';
  let i = 0;
  let inString: '"' | "'" | null = null;
  let escaped = false;
  while (i < input.length) {
    const ch = input[i]!;
    const next = input[i + 1];
    if (inString) {
      out += ch;
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === inString) {
        inString = null;
      }
      i += 1;
      continue;
    }
    if (ch === '"' || ch === "'") {
      inString = ch;
      out += ch;
      i += 1;
      continue;
    }
    if (ch === '/' && next === '/') {
      // Line comment: skip until newline (keep the newline).
      i += 2;
      while (i < input.length && input[i] !== '\n') i += 1;
      continue;
    }
    if (ch === '/' && next === '*') {
      // Block comment: skip until '*/'.
      i += 2;
      while (i < input.length && !(input[i] === '*' && input[i + 1] === '/')) i += 1;
      i += 2;
      continue;
    }
    out += ch;
    i += 1;
  }
  return out;
}

function removeTrailingCommas(input: string): string {
  // Replace a comma that is followed only by whitespace and then a closing
  // brace/bracket with empty. Track strings so we don't touch commas inside
  // quoted text.
  let out = '';
  let i = 0;
  let inString: '"' | "'" | null = null;
  let escaped = false;
  while (i < input.length) {
    const ch = input[i]!;
    if (inString) {
      out += ch;
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === inString) inString = null;
      i += 1;
      continue;
    }
    if (ch === '"' || ch === "'") {
      inString = ch;
      out += ch;
      i += 1;
      continue;
    }
    if (ch === ',') {
      // Look ahead for whitespace then ] or }.
      let j = i + 1;
      while (j < input.length && /\s/.test(input[j]!)) j += 1;
      if (j < input.length && (input[j] === ']' || input[j] === '}')) {
        // Drop the comma.
        i += 1;
        continue;
      }
    }
    out += ch;
    i += 1;
  }
  return out;
}

function smartQuoteSingleQuotes(input: string): string {
  // Find `'...'` strings and re-quote them with `"`. Escape inner double
  // quotes and backslashes. Skip if the segment contains unescaped " or it
  // would change meaningful escapes.
  let out = '';
  let i = 0;
  let inDouble = false;
  let escaped = false;
  while (i < input.length) {
    const ch = input[i]!;
    if (inDouble) {
      out += ch;
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inDouble = false;
      i += 1;
      continue;
    }
    if (ch === '"') {
      inDouble = true;
      out += ch;
      i += 1;
      continue;
    }
    if (ch === "'") {
      // Look for the matching close quote (not escaped).
      let j = i + 1;
      let inner = '';
      let ok = true;
      let sqEscaped = false;
      while (j < input.length) {
        const c = input[j]!;
        if (sqEscaped) {
          inner += c;
          sqEscaped = false;
          j += 1;
          continue;
        }
        if (c === '\\') {
          // Drop the escape; we'll re-add it as appropriate.
          sqEscaped = true;
          j += 1;
          continue;
        }
        if (c === "'") break;
        // If we hit a raw double quote inside a single-quoted string, the
        // swap would change the meaning; bail out.
        if (c === '"') { ok = false; break; }
        inner += c;
        j += 1;
      }
      if (!ok || j >= input.length) {
        // Couldn't safely re-quote; keep the original single-quoted span.
        out += ch;
        i += 1;
        continue;
      }
      // Re-quote as double-quoted, escaping inner " and \.
      out += '"' + inner.replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"';
      i = j + 1;
      continue;
    }
    out += ch;
    i += 1;
  }
  return out;
}

function normalizeLiterals(input: string): string {
  // Replace Python's True/False/None and JS's undefined/NaN with JSON
  // equivalents. Word-boundary so we don't accidentally rewrite inside a
  // string literal like "True or false?" — but we still track strings and
  // skip them.
  let out = '';
  let i = 0;
  let inString: '"' | "'" | null = null;
  let escaped = false;
  while (i < input.length) {
    const ch = input[i]!;
    if (inString) {
      out += ch;
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === inString) inString = null;
      i += 1;
      continue;
    }
    if (ch === '"' || ch === "'") {
      inString = ch;
      out += ch;
      i += 1;
      continue;
    }
    // Token scan: if alphabetic at this position, gather the word.
    if (/[A-Za-z_]/.test(ch)) {
      let j = i;
      while (j < input.length && /[A-Za-z0-9_]/.test(input[j]!)) j += 1;
      const word = input.slice(i, j);
      if (word === 'True') { out += 'true'; i = j; continue; }
      if (word === 'False') { out += 'false'; i = j; continue; }
      if (word === 'None') { out += 'null'; i = j; continue; }
      if (word === 'undefined') { out += 'null'; i = j; continue; }
      if (word === 'NaN') { out += 'null'; i = j; continue; }
      out += word;
      i = j;
      continue;
    }
    out += ch;
    i += 1;
  }
  return out;
}

function balanceDelimiters(input: string): string {
  // Walk the string, tracking open quotes, brackets, braces. If the input
  // ends without closing them, append the missing closes. (Inside a string,
  // we just trust the closing quote exists; if it doesn't, we close the
  // string first.)
  let out = '';
  let i = 0;
  let inString: '"' | "'" | null = null;
  let escaped = false;
  const openStack: ('[' | '{')[] = [];
  let quotesOpened = 0;
  let quotesClosed = 0;
  while (i < input.length) {
    const ch = input[i]!;
    if (inString) {
      out += ch;
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === inString) {
        inString = null;
        quotesClosed += 1;
      }
      i += 1;
      continue;
    }
    if (ch === '"' || ch === "'") {
      inString = ch;
      quotesOpened += 1;
      out += ch;
      i += 1;
      continue;
    }
    if (ch === '[' || ch === '{') {
      openStack.push(ch);
      out += ch;
      i += 1;
      continue;
    }
    if (ch === ']') {
      if (openStack.length > 0 && openStack[openStack.length - 1] === '[') {
        openStack.pop();
      }
      out += ch;
      i += 1;
      continue;
    }
    if (ch === '}') {
      if (openStack.length > 0 && openStack[openStack.length - 1] === '{') {
        openStack.pop();
      }
      out += ch;
      i += 1;
      continue;
    }
    out += ch;
    i += 1;
  }
  // Close any unclosed string first.
  if (inString) {
    out += inString;
    quotesClosed += 1;
  }
  // Then close any open brackets/braces in reverse order.
  while (openStack.length > 0) {
    out += openStack.pop() === '[' ? ']' : '}';
  }
  return out;
}

function wrapUnparseableFragments(input: string, recovered: string[]): string {
  // If we still can't parse, scan for the first position where the
  // tokenizer would be unhappy (e.g., a literal `<` from a generic, or a
  // non-quoted token). Wrap the token at that position as a JSON string and
  // re-try. We use a single-pass scan to find the first offending token;
  // if none is found, the input is left as-is.
  const { wrapped, recovered: chunk } = findAndWrapFirstOffender(input);
  if (chunk !== null) recovered.push(chunk);
  return wrapped;
}

// --- Helpers ---------------------------------------------------------------

function tryParse(s: string): { ok: true; value: unknown } | { ok: false } {
  try {
    return { ok: true, value: JSON.parse(s) };
  } catch {
    return { ok: false };
  }
}

function countCommentsRemoved(before: string, after: string): number {
  // We can't tell exactly; use a heuristic: count `//` or `/*` in `before`
  // that aren't in `after`. Cheap and good enough for the log.
  const beforeCount = (before.match(/\/\/|\/\*/g) ?? []).length;
  const afterCount = (after.match(/\/\/|\/\*/g) ?? []).length;
  return Math.max(0, beforeCount - afterCount);
}

function countCommasRemoved(before: string, after: string): number {
  const beforeCount = (before.match(/,/g) ?? []).length;
  const afterCount = (after.match(/,/g) ?? []).length;
  return Math.max(0, beforeCount - afterCount);
}

function describeUnclosed(before: string, after: string): string {
  // Diff unmatched delimiters between before and after.
  const count = (s: string, ch: string) => (s.match(new RegExp(`\\${ch}`, 'g')) ?? []).length;
  const parts: string[] = [];
  for (const [open, close] of [['{', '}'], ['[', ']']] as const) {
    const beforeOpen = count(before, open);
    const beforeClose = count(before, close);
    const afterOpen = count(after, open);
    const afterClose = count(after, close);
    const unbalanced = (beforeOpen - beforeClose) - (afterOpen - afterClose);
    if (unbalanced > 0) {
      parts.push(`${unbalanced} unclosed ${open}${unbalanced === 1 ? '' : 's'}`);
    }
  }
  // Quote imbalance: if `after` has more `"` than `before`, those are
  // quote characters we appended to close unclosed strings. A single
  // appended quote closes one unclosed string.
  const beforeQuotes = count(before, '"');
  const afterQuotes = count(after, '"');
  if (afterQuotes > beforeQuotes) {
    const added = (afterQuotes - beforeQuotes) / 2;
    parts.push(`${added} unclosed quote${added === 1 ? '' : 's'}`);
  }
  return parts.join(' + ') || 'unclosed delimiter(s)';
}

interface WrapResult {
  wrapped: string;
  recovered: string | null;
}

function findAndWrapFirstOffender(input: string): WrapResult {
  // Walk the string. Track strings + brackets so we don't misclassify
  // punctuation inside a string. The first offender we encounter is the
  // start of a token that should be wrapped as a string. We consume
  // characters from the offender until we hit a structural boundary
  // (whitespace, `,`, `}`, `]`, `:`, EOF) so the entire offending token
  // group is wrapped as one string. This avoids the rolling-fix problem
  // where each iteration wraps one tokenizer-tiny piece and the next
  // iteration's tokenizer re-classifies the inserted wrapping.
  let inString: '"' | "'" | null = null;
  let escaped = false;
  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i]!;
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === inString) inString = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      inString = ch;
      continue;
    }
    // Skip JSON literals (true / false / null). The literal-normalize
    // strategy should have already replaced True/False/None/undefined,
    // but defensive: skip these too.
    if (/[A-Za-z_]/.test(ch)) {
      let j = i;
      while (j < input.length && /[A-Za-z0-9_]/.test(input[j]!)) j += 1;
      const word = input.slice(i, j);
      if (word === 'true' || word === 'false' || word === 'null') {
        i = j - 1;
        continue;
      }
    }
    if (isOffenderChar(ch)) {
      // Consume the rest of the offender token.
      let j = i;
      while (j < input.length && !isBoundary(input[j]!)) j += 1;
      const chunk = input.slice(i, j);
      const wrapped = input.slice(0, i) + '"' + chunk.replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"' + input.slice(j);
      return { wrapped, recovered: chunk };
    }
  }
  return { wrapped: input, recovered: null };
}

function isOffenderChar(ch: string): boolean {
  // Anything that's not JSON syntax, not whitespace, not a digit, not a
  // valid identifier starter. The word-skip above handles `true|false|null`.
  return !/[\s,:{}\[\]"]/.test(ch) && !/[0-9]/.test(ch) && !/[-+eE.]/.test(ch);
}

function isBoundary(ch: string): boolean {
  // Structural characters that signal end of an offender chunk. We
  // intentionally do NOT stop at whitespace — the wrap should consume
  // the whole fragment (including internal whitespace) so the result
  // is one quoted string, not two adjacent ones.
  return /[,{}\[\]:]/.test(ch);
}

// --- Exports for the UI ----------------------------------------------------

export const JSON_CLEANER_LIMITS = {
  STRING_TRUNCATE,
  COLLAPSE_THRESHOLD,
};
