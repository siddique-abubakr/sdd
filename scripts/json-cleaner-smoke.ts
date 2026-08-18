// Smoke test for src/lib/jsonCleaner.ts. Pins the new compiler contract:
// drop tokens that don't conform to JSON, never wrap-as-string.
// Run with: npx tsx scripts/json-cleaner-smoke.ts

import { cleanJson } from '../src/lib/jsonCleaner';

let failed = 0;
function eq(name: string, got: unknown, expected: unknown) {
  const ok = JSON.stringify(got) === JSON.stringify(expected);
  if (!ok) {
    console.error(`FAIL ${name}: got ${JSON.stringify(got)} expected ${JSON.stringify(expected)}`);
    failed += 1;
  } else {
    console.log(`OK ${name}`);
  }
}
function has(name: string, cond: boolean, detail: string) {
  if (!cond) {
    console.error(`FAIL ${name}: ${detail}`);
    failed += 1;
  } else {
    console.log(`OK ${name}`);
  }
}

// 1. Already-valid JSON round-trips.
{
  const r = cleanJson('{"a": 1, "b": [2, 3]}');
  eq('1.ok', r.ok, true);
  eq('1.parsed', r.parsed, { a: 1, b: [2, 3] });
  eq('1.cleaned', r.cleaned, JSON.stringify({ a: 1, b: [2, 3] }));
  eq('1.repairLog', r.repairLog, []);
  eq('1.removed', r.removed, []);
  eq('1.iter', r.iterations, 1);
}

// 2. Tokens that don't conform are dropped, not wrapped.
{
  const r = cleanJson('{"a": 1, "b": <gibberish>, "c": 3}');
  eq('2.ok', r.ok, true);
  eq('2.parsed', r.parsed, { a: 1, c: 3 });
  has('2.removed', r.removed.includes('<gibberish>'), `removed: ${r.removed.join(' | ')}`);
  has('2.log', r.repairLog.some((l) => /Removed/.test(l)), `repairLog: ${r.repairLog.join(' | ')}`);
}

// 3. Comments are stripped.
{
  const r = cleanJson('{"a": 1, /* hello */ "b": 2}');
  eq('3.ok', r.ok, true);
  eq('3.parsed', r.parsed, { a: 1, b: 2 });
  has('3.log', r.repairLog.some((l) => /comment/i.test(l)), `repairLog: ${r.repairLog.join(' | ')}`);
}

// 4. Trailing commas are dropped.
{
  const r = cleanJson('{"a": 1, "b": 2,}');
  eq('4.ok', r.ok, true);
  eq('4.parsed', r.parsed, { a: 1, b: 2 });
}

// 5. Single-quoted strings are converted.
{
  const r = cleanJson("{'a': 1, 'b': 'hello'}");
  eq('5.ok', r.ok, true);
  eq('5.parsed', r.parsed, { a: 1, b: 'hello' });
}

// 6. Python literals are normalized.
{
  const r = cleanJson('{"a": True, "b": False, "c": None}');
  eq('6.ok', r.ok, true);
  eq('6.parsed', r.parsed, { a: true, b: false, c: null });
}

// 7. Unclosed brackets are balanced (the reconstructor closes them).
{
  const r = cleanJson('{"a": [1, 2, 3');
  eq('7.ok', r.ok, true);
  eq('7.parsed', r.parsed, { a: [1, 2, 3] });
}

// 8. Pure junk collapses to null.
{
  const r = cleanJson('xyzqquasijunk');
  eq('8.ok', r.ok, false);
  eq('8.parsed', r.parsed, null);
  eq('8.cleaned', r.cleaned, 'null');
  has('8.removed', r.removed.includes('xyzqquasijunk'), `removed: ${r.removed.join(' | ')}`);
}

// 9. Empty input is a no-op.
{
  const r = cleanJson('');
  eq('9.ok', r.ok, false);
  eq('9.cleaned', r.cleaned, 'null');
  eq('9.parsed', r.parsed, null);
  eq('9.removed', r.removed, []);
  eq('9.iter', r.iterations, 1);
}

// 10. "No data lost" — dropped fragments are preserved verbatim in `removed`.
{
  const r = cleanJson('{"a": 1, "b": <drop me>, "c": 3}');
  eq('10.ok', r.ok, true);
  eq('10.parsed', r.parsed, { a: 1, c: 3 });
  has('10.removed', r.removed.includes('<drop me>'), `removed: ${r.removed.join(' | ')}`);
}

// 11. Keys that aren't strings are coerced.
{
  const r = cleanJson('{42: "answer"}');
  eq('11.ok', r.ok, true);
  eq('11.parsed', r.parsed, { 42: 'answer' });
}

// 12. The removed field is verbatim — slice it back from the input.
{
  const input = '{"a": 1, "b": <weird thing>, "c": 3}';
  const r = cleanJson(input);
  has('12.verbatim', r.removed.includes('<weird thing>'), `removed: ${r.removed.join(' | ')}`);
}

// 13. Multiple stray tokens in the value position are preserved as one chunk.
{
  const r = cleanJson('{"a": <drop1> <drop2>, "b": 1}');
  eq('13.parsed', r.parsed, { b: 1 });
  has('13.removed', r.removed.includes('<drop1> <drop2>'), `removed: ${r.removed.join(' | ')}`);
}

// 14. Multiple stray tokens across multiple keys are all dropped.
{
  const r = cleanJson('{"a": 1, "b": <one>, "c": 2, "d": <two>, "e": 3}');
  eq('14.parsed', r.parsed, { a: 1, c: 2, e: 3 });
  has('14.removed', r.removed.includes('<one>') && r.removed.includes('<two>'), `removed: ${r.removed.join(' | ')}`);
}

// 15. Stray tokens in arrays are dropped.
{
  const r = cleanJson('{"arr": [1, <drop>, 2, 3, <drop>, 4]}');
  eq('15.parsed', r.parsed, { arr: [1, 2, 3, 4] });
  has('15.removed', r.removed.length === 2, `removed length: ${r.removed.length}`);
}

// 16. Stray tokens in nested objects are dropped.
{
  const r = cleanJson('{"a": {"b": <drop>, "c": 1}, "d": 2}');
  eq('16.parsed', r.parsed, { a: { c: 1 }, d: 2 });
  has('16.removed', r.removed.includes('<drop>'), `removed: ${r.removed.join(' | ')}`);
}

// 17. Three drops in a row.
{
  const r = cleanJson('{"a": <one>, "b": <two>, "c": <three>}');
  eq('17.parsed', r.parsed, {});
  has('17.removed', r.removed.length === 3, `removed length: ${r.removed.length}`);
}

// 18. The filter runs through the WHOLE JSON — no early exit on first violation.
{
  const r = cleanJson('[<a>, 1, <b>, 2, <c>, 3, <d>, 4, <e>]');
  eq('18.parsed', r.parsed, [1, 2, 3, 4]);
  has('18.removed', r.removed.length === 5, `removed length: ${r.removed.length}`);
}

// 19. Stringified JSON (starts with `"`) is decoded and recursed.
{
  const r = cleanJson('"{\\"a\\": 1, \\"b\\": [2, 3]}"');
  eq('19.parsed', r.parsed, { a: 1, b: [2, 3] });
  has('19.cleaned', r.cleaned === '{"a":1,"b":[2,3]}', `cleaned: ${r.cleaned}`);
  eq('19.ok', r.ok, true);
}

// 20. Python-repr-style JSON (starts with `{<` or `{\\` etc.) is unescaped.
{
  // The file's literal content is `{\"staff": {}, \"attachments\": [], \"rubric": ...}`.
  // After unescape it becomes `{"staff": {}, "attachments": [], "rubric": ...}`.
  const r = cleanJson('{\\"a\\": 1, \\"b\\": 2}');
  eq('20.parsed', r.parsed, { a: 1, b: 2 });
  eq('20.ok', r.ok, true);
}

// 21. Stray token with `\\"hello\\"` is one chunk (the JSON-escape pairs are
// unit-pairs in the stray accumulator, not shed).
{
  const r = cleanJson('{"a": 1, "b": <\\"hello\\">, "c": 3}');
  // The whole <\\"hello\\"> is dropped; a and c survive.
  eq('21.parsed', r.parsed, { a: 1, c: 3 });
  const expected = '<\\"hello\\">';
  has('21.removed', r.removed.includes(expected), `removed: ${r.removed.join(' | ')}`);
}

// 22. Stray token with `\n` (newline escape) is one chunk.
{
  const r = cleanJson('{"a": 1, "b": <a\\nb>, "c": 3}');
  eq('22.parsed', r.parsed, { a: 1, c: 3 });
  has('22.removed', r.removed.includes('<a\\nb>'), `removed: ${r.removed.join(' | ')}`);
}

if (failed > 0) {
  console.error(`\n${failed} test(s) failed`);
  process.exit(1);
} else {
  console.log('\nAll tests passed.');
}
