import { useState, type ChangeEvent } from 'react';
import Head from 'next/head';
import { ClipboardCopy, Eraser, FlaskConical, RefreshCw, Wrench } from 'lucide-react';
import { Layout } from '@/components/Layout';
import { JsonTree } from '@/components/JsonTree';
import { cleanJson, type CleanResult } from '@/lib/jsonCleaner';

const SAMPLE_MESSY = `{
  // Comments & trailing commas
  'staff': {},
  'attachments': [],
  'rubric': {
    'scoring_method': 'manual',
    'criterias': [
      {
        'name': 'cad08d96-622e-4f3d-8b1d-135bbdc7047f',
        'order_num': 0,
        'label': 'I/O Architecture Identification',
        'is_automated': False,
        'feedback': 'optional',
        'prompt': 'Evaluate if the response correctly identifies the architecture as an image classification problem requiring a single image input and yielding two distinct outputs.',
        'options': [
          { 'name': 'dbdb89ed-8315-4de3-ac91-0d144e485ecb', 'points': 5, 'order_num': 0, 'label': 'Pass', 'explanation': 'The response correctly frames the problem as needing one input that branches into two separate outputs.' },
          { 'name': 'f1ffee59-f863-4f2e-9a21-04409796dd74', 'points': 0, 'order_num': 1, 'label': 'Fail', 'explanation': 'The response fails to identify the 1-input-to-2-outputs structure.' },
        ],
      },
      True,
    ],
  },
`;

export default function JsonCleanerPage() {
  const [input, setInput] = useState('');
  const [result, setResult] = useState<CleanResult | null>(null);
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'failed'>('idle');

  function onInputChange(e: ChangeEvent<HTMLTextAreaElement>) {
    setInput(e.target.value);
  }

  function clean() {
    setResult(cleanJson(input));
    setCopyState('idle');
  }

  function clear() {
    setInput('');
    setResult(null);
    setCopyState('idle');
  }

  function loadSample() {
    setInput(SAMPLE_MESSY);
    setResult(null);
    setCopyState('idle');
  }

  async function copyOutput() {
    if (!result) return;
    try {
      await navigator.clipboard.writeText(result.cleaned);
      setCopyState('copied');
      setTimeout(() => setCopyState('idle'), 1500);
    } catch {
      setCopyState('failed');
      setTimeout(() => setCopyState('idle'), 1500);
    }
  }

  // We deliberately do NOT auto-clean on input. The user clicks "Clean"
  // on demand. This keeps the page fast for large pastes and lets the
  // user work iteratively.
  const trimmedInput = input.trim();
  const statusLine = trimmedInput.length === 0
    ? 'no input'
    : !result
      ? 'press Clean to compile + validate'
      : result.ok
        ? `Compiled cleanly · ${result.repairLog.length} change${result.repairLog.length === 1 ? '' : 's'} applied · ${result.removed.length} token${result.removed.length === 1 ? '' : 's'} removed.`
        : `Could not parse. ${result.repairLog.length} change${result.repairLog.length === 1 ? '' : 's'} applied, ${result.removed.length} fragment${result.removed.length === 1 ? '' : 's'} removed.`;

  return (
    <Layout>
      <Head>
        <title>sdd · json cleaner</title>
      </Head>

      <section className="animate-fade-in">
        <div className="text-[11px] uppercase tracking-[0.3em] text-zinc-500 flex items-center gap-2">
          <Wrench className="h-3.5 w-3.5" />
          tool
        </div>
        <h1 className="mt-1 text-3xl font-semibold text-zinc-50">JSON Cleaner</h1>
        <p className="mt-2 text-zinc-400 max-w-2xl">
          Paste any text. We tokenize it like a JSON parser and rebuild it
          cleanly. Tokens that do not conform to the JSON grammar (stray
          symbols, malformed fragments, unparseable quotes) are dropped
          from the output — never wrapped as strings. The dropped
          fragments are preserved verbatim in the panel below so you can
          copy them back if they were real data.
        </p>
      </section>

      <section className="mt-8 grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="space-y-4">
          <label className="block">
            <span className="text-[10px] uppercase tracking-[0.2em] text-zinc-500">input</span>
            <textarea
              value={input}
              onChange={onInputChange}
              rows={20}
              spellCheck={false}
              className="mt-1 w-full rounded-md border border-zinc-800 bg-zinc-900/40 px-3 py-2 font-mono text-[12px] text-zinc-100 focus:border-zinc-600 focus:outline-none"
              placeholder='{"a": 1, "b": [2, 3],}'
            />
          </label>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={clean}
              disabled={trimmedInput.length === 0}
              className="inline-flex items-center gap-1 rounded-md border border-zinc-700 bg-zinc-100 px-3 py-1.5 text-sm font-medium text-zinc-900 hover:bg-white disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <RefreshCw className="h-4 w-4" />
              Clean
            </button>
            <button
              type="button"
              onClick={loadSample}
              className="inline-flex items-center gap-1 rounded-md border border-zinc-800 px-3 py-1.5 text-sm text-zinc-200 hover:border-zinc-600"
            >
              <FlaskConical className="h-4 w-4" />
              Load sample
            </button>
            <button
              type="button"
              onClick={clear}
              className="inline-flex items-center gap-1 rounded-md border border-zinc-800 px-3 py-1.5 text-sm text-zinc-200 hover:border-zinc-600"
            >
              <Eraser className="h-4 w-4" />
              Clear
            </button>
            <button
              type="button"
              onClick={copyOutput}
              disabled={!result}
              className="ml-auto inline-flex items-center gap-1 rounded-md border border-zinc-800 px-3 py-1.5 text-sm text-zinc-200 hover:border-zinc-600 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <ClipboardCopy className="h-4 w-4" />
              {copyState === 'copied' ? 'Copied' : copyState === 'failed' ? 'Copy failed' : 'Copy output'}
            </button>
          </div>

          <p className="text-[11px] uppercase tracking-[0.2em] text-zinc-500">{statusLine}</p>
        </div>

        <div className="space-y-4">
          {result && result.ok ? (
            <div className="rounded-md border border-zinc-800 bg-zinc-900/40 p-4">
              <div className="text-[10px] uppercase tracking-[0.2em] text-zinc-500 mb-2">tree view</div>
              <JsonTree value={result.parsed} />
            </div>
          ) : null}

          {result && !result.ok ? (
            <div className="rounded-md border border-accent-fail/40 bg-accent-fail/5 p-4 text-sm text-accent-fail">
              We could not parse this input. The removed fragments below are
              preserved verbatim; you can copy them back into the input if
              they were real data.
            </div>
          ) : null}

          {result && result.repairLog.length > 0 ? (
            <div className="rounded-md border border-zinc-800 bg-zinc-900/40 p-4">
              <div className="text-[10px] uppercase tracking-[0.2em] text-zinc-500 mb-2">
                compile log ({result.repairLog.length})
              </div>
              <ul className="list-disc list-inside text-[12px] text-zinc-300 space-y-1">
                {result.repairLog.map((line, i) => (
                  <li key={i}>{line}</li>
                ))}
              </ul>
            </div>
          ) : null}

          {result && result.removed.length > 0 ? (
            <div className="rounded-md border border-accent-warn/40 bg-accent-warn/5 p-4">
              <div className="text-[10px] uppercase tracking-[0.2em] text-accent-warn mb-2">
                {result.removed.length} token{result.removed.length === 1 ? '' : 's'} removed
              </div>
              <p className="text-[11px] text-accent-warn/80 mb-2">
                These tokens were dropped from the JSON output. They are
                preserved verbatim below — copy them back into your input
                if they were real data.
              </p>
              <div className="space-y-2">
                {result.removed.map((chunk, i) => (
                  <pre
                    key={i}
                    className="text-[11px] font-mono text-accent-warn bg-zinc-950/60 rounded border border-accent-warn/30 px-2 py-1 overflow-x-auto"
                  >
                    {chunk}
                  </pre>
                ))}
              </div>
            </div>
          ) : null}

          {!result && trimmedInput.length > 0 ? (
            <div className="rounded-md border border-dashed border-zinc-800 bg-zinc-900/20 p-4 text-[12px] text-zinc-500">
              Press Clean to compile + validate.
            </div>
          ) : null}

          {!result && trimmedInput.length === 0 ? (
            <div className="rounded-md border border-dashed border-zinc-800 bg-zinc-900/20 p-4 text-[12px] text-zinc-500">
              no input
            </div>
          ) : null}
        </div>
      </section>
    </Layout>
  );
}
