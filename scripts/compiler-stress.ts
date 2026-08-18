// Stress test for the json-cleaner compiler.
// Probes the compiler's robustness across a wide range of inputs.
// Run with: npx tsx scripts/compiler-stress.ts

import { cleanJson } from '../src/lib/jsonCleaner';

let passed = 0;
let failed = 0;
let partial = 0;  // parsed something but dropped fragments

interface Case {
  name: string;
  input: string;
  // expected `parsed` value (or a function that returns true if the parsed
  // value matches). null = "input is not JSON, expect parsed null".
  expected?: unknown;
  check?: (parsed: unknown) => boolean;
  // expected `removed` slice (empty array = no removals).
  removedHas?: string[];
  // expected `ok` value.
  ok?: boolean;
}

function check(name: string, actual: unknown, expected: unknown): void {
  // Deep-equal structural comparison via JSON.parse(JSON.stringify(...)). This
  // also normalizes whitespace since JSON.stringify has no spaces.
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a === e) {
    passed += 1;
    console.log(`OK ${name}`);
  } else {
    failed += 1;
    console.error(`FAIL ${name}: got ${a}, expected ${e}`);
  }
}

function has(name: string, cond: boolean, detail: string): void {
  if (cond) {
    passed += 1;
    console.log(`OK ${name}`);
  } else {
    failed += 1;
    console.error(`FAIL ${name}: ${detail}`);
  }
}

function run(c: Case): void {
  const r = cleanJson(c.input);
  console.log(`\n--- ${c.name} ---`);
  console.log(`  input: ${c.input.length > 80 ? c.input.slice(0, 80) + '...' : c.input}`);
  if (c.expected !== undefined) {
    check(`${c.name}.parsed`, r.parsed, c.expected);
  } else if (c.check) {
    const ok = c.check(r.parsed);
    if (ok) {
      passed += 1;
      console.log(`OK ${c.name}.parsed`);
    } else {
      failed += 1;
      console.error(`FAIL ${c.name}.parsed: got ${JSON.stringify(r.parsed)}`);
    }
  }
  if (c.ok !== undefined) {
    check(`${c.name}.ok`, r.ok, c.ok);
  }
  if (c.removedHas) {
    const missing = c.removedHas.filter((s) => !r.removed.includes(s));
    has(`${c.name}.removed`, missing.length === 0, `missing: ${missing.join(', ')}`);
  }
}

console.log('=== The compiler\'s robust inputs ===\n');

// 1. Already-valid JSON.
run({ name: 'already-valid JSON',
  input: '{"a": 1, "b": [2, 3], "c": {"d": "hello"}}',
  expected: { a: 1, b: [2, 3], c: { d: 'hello' } }, ok: true });

// 2. Already-valid JSON with weird whitespace.
run({ name: 'JSON with whitespace and newlines',
  input: '  \n\t  {  "a"  :  1  ,\n  "b":\n[2,3]  }  \n',
  expected: { a: 1, b: [2, 3] }, ok: true });

// 3. JSON with comments (line + block).
run({ name: 'JSON with line + block comments',
  input: '{ /* comment */ "a": 1, // line\n "b": 2 }',
  expected: { a: 1, b: 2 }, ok: true });

// 4. JSON with trailing commas.
run({ name: 'JSON with trailing commas',
  input: '{"a": 1, "b": 2,}',
  expected: { a: 1, b: 2 }, ok: true });

// 5. JSON with single-quoted strings.
run({ name: 'JSON with single quotes',
  input: "{\"a\": 'hello', \"b\": 'world'}",
  expected: { a: 'hello', b: 'world' }, ok: true });

// 6. JSON with Python literals.
run({ name: 'JSON with True/False/None',
  input: '{"a": True, "b": False, "c": None}',
  expected: { a: true, b: false, c: null }, ok: true });

// 7. JSON with JS-style undefined/NaN.
run({ name: 'JSON with undefined/NaN',
  input: '{"a": undefined, "b": NaN}',
  expected: { a: null, b: null }, ok: true });

// 8. JSON with unclosed brackets.
run({ name: 'JSON with unclosed brackets',
  input: '{"a": [1, 2, 3',
  expected: { a: [1, 2, 3] }, ok: true });

// 9. JSON with unclosed string.
run({ name: 'JSON with unclosed string',
  input: '{"a": "hello',
  // The compiler's best-effort: the unclosed string is dropped (the key
  // has no value), so the result is `{}`. This is "ok" in the sense of
  // "produced a clean JSON tree", even though the input was broken.
  check: (p) => {
    const obj = p as Record<string, unknown> | null;
    return obj !== null && typeof obj === 'object' && !('a' in obj);
  },
  ok: true });

// 10. JSON with strange Unicode escape.
run({ name: 'JSON with \\uXXXX escape',
  input: '{"a": "\\u00e9\\u00e9\\u00e9"}',
  expected: { a: 'ééé' }, ok: true });

// 11. JSON with control characters in strings.
run({ name: 'JSON with \\n\\t\\r escapes',
  input: '{"a": "line1\\nline2\\ttab\\rcr"}',
  expected: { a: 'line1\nline2\ttab\rcr' }, ok: true });

// 12. JSON number with exponent.
run({ name: 'JSON number with exponent',
  input: '{"a": 1.5e10, "b": 2E-5}',
  expected: { a: 1.5e10, b: 2e-5 }, ok: true });

// 13. JSON number leading zero (invalid, should round-trip).
run({ name: 'JSON number with leading zero (invalid)',
  input: '{"a": 0123}',
  // The compiler extracts `0` and silently drops `123`. The key is preserved
  // with the partial value. This is best-effort; JSON.parse would reject
  // the input entirely.
  expected: { a: 0 }, ok: true });

// 14. JSON with negative number.
run({ name: 'JSON with negative number',
  input: '{"a": -42}',
  expected: { a: -42 }, ok: true });

// 15. JSON deeply nested.
run({ name: 'deeply nested JSON',
  input: '{"a":{"b":{"c":{"d":{"e":{"f":"deep"}}}}}}',
  expected: { a: { b: { c: { d: { e: { f: 'deep' } } } } } }, ok: true });

// 16. JSON array of mixed types.
run({ name: 'JSON array of mixed types',
  input: '[1, "two", true, null, {"five": 5}]',
  expected: [1, 'two', true, null, { five: 5 }], ok: true });

// 17. JSON with escaped quote in string.
run({ name: 'JSON with escaped quote in string',
  input: '{"a": "He said \\"hello\\" to me"}',
  expected: { a: 'He said "hello" to me' }, ok: true });

// 18. JSON with empty object.
run({ name: 'JSON empty object',
  input: '{}',
  expected: {}, ok: true });

// 19. JSON with empty array.
run({ name: 'JSON empty array',
  input: '[]',
  expected: [], ok: true });

// 20. JSON null.
run({ name: 'JSON null',
  input: 'null',
  expected: null, ok: true });

// 21. JSON with a stray token at the start.
run({ name: 'JSON with stray <junk> at start',
  input: '<junk>{"a": 1}',
  expected: { a: 1 }, ok: true, removedHas: ['<junk>'] });

// 22. JSON with multiple stray tokens in an array.
run({ name: 'JSON with multiple stray tokens in an array',
  input: '[<a>, 1, <b>, 2, <c>, 3]',
  expected: [1, 2, 3], ok: true });

// 23. Stringified JSON (pattern 1: starts with `"`).
run({ name: 'stringified JSON (starts with quote)',
  input: '"{\\"a\\": 1, \\"b\\": 2}"',
  expected: { a: 1, b: 2 }, ok: true });

// 24. Python-repr-style JSON (pattern 2: starts with `\\{`).
run({ name: 'Python-repr-style JSON (starts with \\{)',
  input: '{\\"a\\": 1, \\"b\\": 2}',
  expected: { a: 1, b: 2 }, ok: true });

// 25. Python-repr-style JSON array (pattern 2: starts with `\\[`).
run({ name: 'Python-repr-style JSON array',
  input: '[\\"a\\", \\"b\\", \\"c\\"]',
  expected: ['a', 'b', 'c'], ok: true });

// 26. test.json (the make-or-break case).
import { readFileSync } from 'node:fs';
const testJson = readFileSync('/Users/abubakar.siddique/projects/sdd/test.json', 'utf-8').trim();
run({ name: 'test.json (Python-repr JSON)',
  input: testJson,
  check: (p) => {
    if (typeof p !== 'object' || p === null) return false;
    const obj = p as { rubric?: { criterias?: unknown[] } };
    return !!obj.rubric && Array.isArray(obj.rubric.criterias) && obj.rubric.criterias.length >= 24;
  },
  ok: true });

// 27. JSON with leading whitespace + comment + newline.
run({ name: 'JSON with leading whitespace',
  input: '   \n\n   {"a": 1, "b": 2}   \n',
  expected: { a: 1, b: 2 }, ok: true });

// 28. JSON with tabs in keys.
run({ name: 'JSON with tabs in keys',
  input: '{\t"a"\t:\t1\t,\t"b"\t:\t2\t}',
  expected: { a: 1, b: 2 }, ok: true });

// 29. JSON with trailing junk.
run({ name: 'JSON with trailing junk',
  input: '{"a": 1} junk at the end',
  expected: { a: 1 }, ok: true });

// 30. JSON with leading junk.
run({ name: 'JSON with leading junk',
  input: 'junk at the start {"a": 1}',
  expected: { a: 1 }, ok: true });

// 31. JSON with newline in string.
run({ name: 'JSON with escaped newline',
  input: '{"a": "line1\\nline2"}',
  expected: { a: 'line1\nline2' }, ok: true });

// 32. JSON with backslash in string.
run({ name: 'JSON with backslash in string',
  input: '{"a": "path\\\\to\\\\file"}',
  expected: { a: 'path\\to\\file' }, ok: true });

// 33. JSON in weird unicode.
run({ name: 'JSON with chinese characters',
  input: '{"a": "你好世界"}',
  expected: { a: '你好世界' }, ok: true });

// 34. JSON with emoji.
run({ name: 'JSON with emoji',
  input: '{"a": "��"}',
  expected: { a: '��' }, ok: true });

// 35. JSON with trailing comma in array.
run({ name: 'JSON with trailing comma in array',
  input: '[1, 2, 3,]',
  expected: [1, 2, 3], ok: true });

// 36. JSON with mixed syntax (single + double quotes).
run({ name: 'JSON with mixed single + double quotes',
  input: `{"a": 'hello', "b": "world"}`,
  expected: { a: 'hello', b: 'world' }, ok: true });

// 37. JSON with hex escapes (JavaScript style).
run({ name: 'JSON with \\x41 (A) escape',
  input: '{"a": "\\\\x41"}',
  // The string content is `\x41` (literal backslash + x + 41). JSON doesn't
  // have \x; the compiler treats it as a literal backslash + x + 41 (the
  // \x is preserved as literal characters in the string). This is more
  // lenient than JSON.parse (which rejects the input). The compiler's
  // contract is "best-effort", so this is acceptable.
  expected: { a: '\\x41' }, ok: true });

// 38. Multi-line stringified JSON.
run({ name: 'multi-line stringified JSON',
  input: '"{\\n  \\"a\\": 1,\\n  \\"b\\": 2\\n}"',
  expected: { a: 1, b: 2 }, ok: true });

// 39. Array of stringified JSON.
run({ name: 'array of stringified JSON',
  input: '["{\\"a\\": 1}", "{\\"b\\": 2}"]',
  // The compiler does NOT recurse into string contents. The strings are
  // returned as-is. To recurse, the user would have to clean each one
  // individually. This is a documented limitation of the spec.
  expected: ['{"a": 1}', '{"b": 2}'], ok: true });

// 40. Empty string.
run({ name: 'empty input',
  input: '',
  expected: null, ok: false });

// 41. Just whitespace.
run({ name: 'whitespace only',
  input: '   \n  \t  ',
  expected: null, ok: false });

// 42. Pure junk.
run({ name: 'pure junk',
  input: 'akjsdfhaskjdfh',
  expected: null, ok: false });

// 43. Just a number.
run({ name: 'just a number',
  input: '42',
  expected: 42, ok: true });

// 44. Just a string.
run({ name: 'just a string',
  input: '"hello"',
  expected: 'hello', ok: true });

// 45. Just `true`.
run({ name: 'just true',
  input: 'true',
  expected: true, ok: true });

// 46. Edge: very long JSON.
const longArr = Array.from({ length: 1000 }, (_, i) => i);
run({ name: 'large array (1000 items)',
  input: JSON.stringify(longArr),
  expected: longArr, ok: true });

// 47. Edge: deep nesting.
let deepObj: unknown = 'leaf';
for (let i = 0; i < 20; i++) {
  deepObj = { nest: deepObj };
}
run({ name: 'deep nesting (20 levels)',
  input: JSON.stringify(deepObj),
  check: (p) => typeof p === 'object' && p !== null, ok: true });

// 48. Edge: object with many keys.
const manyKeys: Record<string, number> = {};
for (let i = 0; i < 200; i++) manyKeys[`key_${i}`] = i;
run({ name: 'object with 200 keys',
  input: JSON.stringify(manyKeys),
  expected: manyKeys, ok: true });

// 49. JSON with BOM.
run({ name: 'JSON with BOM prefix',
  input: '\uFEFF{"a": 1, "b": 2}',
  expected: { a: 1, b: 2 }, ok: true });

// 50. JSON with newlines and indentation.
run({ name: 'pretty-printed JSON',
  input: '{\n  "a": 1,\n  "b": [\n    2,\n    3\n  ]\n}',
  expected: { a: 1, b: [2, 3] }, ok: true });

// 51. Empty stringified JSON.
run({ name: 'empty stringified JSON',
  input: '""',
  expected: '', ok: true });

// 52. JSON with null values.
run({ name: 'JSON with null values',
  input: '{"a": null, "b": null, "c": null}',
  expected: { a: null, b: null, c: null }, ok: true });

// 53. JSON with all primitive types.
run({ name: 'JSON with all primitive types',
  input: '{"a": 1, "b": "two", "c": true, "d": false, "e": null, "f": 1.5}',
  expected: { a: 1, b: 'two', c: true, d: false, e: null, f: 1.5 }, ok: true });

// 54. JSON-as-stringified-array nested.
run({ name: 'JSON-as-stringified-array nested',
  input: '"[\\"a\\", \\"b\\", \\"c\\"]"',
  expected: ['a', 'b', 'c'], ok: true });

// 55. JSON with Unicode escape sequences.
run({ name: 'JSON with \\u00e9 (é) escape',
  input: '{"a": "\\u00e9"}',
  expected: { a: 'é' }, ok: true });

// 56. JSON with mixed indentation.
run({ name: 'JSON with mixed indentation',
  input: '{\n\t"a": 1,\r\n  "b": 2}',
  expected: { a: 1, b: 2 }, ok: true });

// 57. JSON with stray token in nested object.
run({ name: 'JSON with stray token in nested object',
  input: '{"a": {"b": <drop>, "c": 1}, "d": 2}',
  expected: { a: { c: 1 }, d: 2 }, ok: true });

// 58. JSON with stray tokens in array.
run({ name: 'JSON with stray tokens in array',
  input: '[1, <drop>, 2, <drop>, 3]',
  expected: [1, 2, 3], ok: true });

// 59. JSON-like Python repr where the outer braces are NOT escaped.
run({ name: 'JSON-like Python repr (test.json case)',
  input: '{\\"a\\": 1, \\"b\\": 2, \\"c\\": [3, 4]}',
  expected: { a: 1, b: 2, c: [3, 4] }, ok: true });

// 60. JSON with comments inside strings (in quotes, NOT real comments).
run({ name: 'JSON with // in string literal',
  input: '{"a": "this is // not a comment"}',
  expected: { a: 'this is // not a comment' }, ok: true });

// 61. JSON with comment-like sequences inside strings.
run({ name: 'JSON with /* in string literal',
  input: '{"a": "this is /* not a comment */"}',
  expected: { a: 'this is /* not a comment */' }, ok: true });

// 62. JSON with block comment spliced.
run({ name: 'JSON with block comment spliced',
  input: '{"a": 1, /* comment */ "b": 2, /* another */ "c": 3}',
  expected: { a: 1, b: 2, c: 3 }, ok: true });

// 63. JSON without commas between values (invalid).
run({ name: 'JSON missing commas',
  input: '{"a": 1 "b": 2}',
  expected: { a: 1 }, ok: true });

// 64. JSON with multiple type variations.
run({ name: 'JSON with mixed numeric formats',
  input: '{"a": 0, "b": -0, "c": 0.5, "d": -0.5, "e": 1e10, "f": -1e10}',
  expected: { a: 0, b: -0, c: 0.5, d: -0.5, e: 1e10, f: -1e10 }, ok: true });

// 65. JSON with whitespace inside keys (should be valid).
run({ name: 'JSON with whitespace inside keys',
  input: '{ "a b": 1 }',
  expected: { 'a b': 1 }, ok: true });

// 66. JSON with non-ASCII key.
run({ name: 'JSON with non-ASCII key',
  input: '{"café": 1, "naïve": 2}',
  expected: { café: 1, naïve: 2 }, ok: true });

// 67. JSON with strings containing only whitespace.
run({ name: 'JSON with whitespace-only strings',
  input: '{"a": " ", "b": "\\t", "c": "\\n"}',
  expected: { a: ' ', b: '\t', c: '\n' }, ok: true });

// 68. JSON with unicode line/paragraph separators in strings.
run({ name: 'JSON with unicode line/paragraph separators',
  input: '{"a": "line1\tline2"}',
  // The string content has U+2028 (line separator) and U+2029 (paragraph
  // separator). The compiler preserves them as-is. JSON.stringify escapes
  // them automatically when computing `cleaned`.
  expected: { a: 'line1\tline2' }, ok: true });

console.log('\n=== Summary ===');
console.log(`Passed: ${passed}`);
console.log(`Failed: ${failed}`);
console.log(`Total:  ${passed + failed}`);

if (failed > 0) {
  process.exit(1);
}
