// Acceptance test for the json-cleaner-unescape spec.
//
// Loads test.json from the repo root and runs `cleanJson` on it. The
// file content is a stringified JSON: a JSON-encoded string that itself
// contains the rubric JSON. The compiler must unescape the outer string,
// then process the inner JSON, and produce a tree with the expected
// structure (staff, attachments, rubric, with rubric.criterias being
// an array of 24+ items).
//
// Run with: npx tsx scripts/test-json-cleaner.ts

import { readFileSync } from 'node:fs';
import { cleanJson } from '../src/lib/jsonCleaner';

let failed = 0;
function has(name: string, cond: boolean, detail: string) {
  if (!cond) {
    console.error(`FAIL ${name}: ${detail}`);
    failed += 1;
  } else {
    console.log(`OK ${name}`);
  }
}

const TEST_FILE = '/Users/abubakar.siddique/projects/sdd/test.json';
const raw = readFileSync(TEST_FILE, 'utf-8').trim();

has('input-non-empty', raw.length > 0, 'test.json is empty');

const r = cleanJson(raw);

has('ok', r.ok, 'compiler did not produce a clean tree');
has('parsed-not-null', r.parsed !== null, 'parsed is null');
has('cleaned-round-trips', (() => {
  try {
    JSON.parse(r.cleaned);
    return true;
  } catch {
    return false;
  }
})(), `cleaned is not valid JSON: ${r.cleaned.slice(0, 80)}`);

interface Parsed {
  staff: unknown;
  attachments: unknown;
  rubric: {
    scoring_method: string;
    criterias: Array<{
      name: string;
      order_num: number;
      label: string;
      is_automated: boolean;
      feedback: string;
      prompt: string;
      options: Array<{
        name: string;
        points: number;
        order_num: number;
        label: string;
        explanation: string;
      }>;
    }>;
  };
}
const parsed = r.parsed as Parsed | null;
has('has-top-keys', parsed !== null && !!parsed.staff && Array.isArray(parsed.attachments) && !!parsed.rubric, 'top-level keys missing');

if (parsed && parsed.rubric) {
  has('scoring-method', parsed.rubric.scoring_method === 'manual', `scoring_method is ${parsed.rubric.scoring_method}`);
  has('criterias-array', Array.isArray(parsed.rubric.criterias), 'criterias is not an array');
  has('criterias-count', parsed.rubric.criterias.length >= 24, `criterias has ${parsed.rubric.criterias.length} items, expected >= 24`);

  if (parsed.rubric.criterias.length > 0) {
    const first = parsed.rubric.criterias[0]!;
    has('first-has-name', typeof first.name === 'string' && first.name.length > 0, `first.name is ${first.name}`);
    has('first-has-order_num', typeof first.order_num === 'number', `first.order_num is ${first.order_num}`);
    has('first-has-label', typeof first.label === 'string' && first.label.length > 0, `first.label is ${first.label}`);
    has('first-has-is_automated', typeof first.is_automated === 'boolean', `first.is_automated is ${first.is_automated}`);
    has('first-has-feedback', typeof first.feedback === 'string', `first.feedback is ${first.feedback}`);
    has('first-has-prompt', typeof first.prompt === 'string' && first.prompt.length > 0, `first.prompt length is ${first.prompt.length}`);
    has('first-has-options', Array.isArray(first.options) && first.options.length > 0, `first.options.length is ${first.options.length}`);

    if (first.options.length > 0) {
      const firstOption = first.options[0]!;
      has('first-option-name', typeof firstOption.name === 'string' && firstOption.name.length > 0, `first option name is ${firstOption.name}`);
      has('first-option-points', typeof firstOption.points === 'number', `first option points is ${firstOption.points}`);
      has('first-option-order_num', typeof firstOption.order_num === 'number', `first option order_num is ${firstOption.order_num}`);
      has('first-option-label', typeof firstOption.label === 'string' && firstOption.label.length > 0, `first option label is ${firstOption.label}`);
      has('first-option-explanation', typeof firstOption.explanation === 'string' && firstOption.explanation.length > 0, `first option explanation length is ${firstOption.explanation.length}`);
    }
  }
}

if (failed > 0) {
  console.error(`\n${failed} test(s) failed`);
  process.exit(1);
} else {
  console.log('\nAll tests passed.');
}
