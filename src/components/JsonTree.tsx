'use client';

// Recursive renderer for any parsed JSON value. Each object/array becomes
// a <details>/<summary> pair; primitives render as colored inline tokens.
//
// Two escape hatches keep the tree readable for big inputs:
//   - String values longer than 100 chars are truncated with a "show full"
//     toggle.
//   - Arrays longer than 50 items render the first 50 with a "show N more"
//     toggle. (The constant lives in jsonCleaner.ts so we have one source.)
//
// Hover on any node shows its JSON path (e.g. `$.rubric.criterias[0].name`).

import { useState, type ReactNode } from 'react';
import { JSON_CLEANER_LIMITS } from '@/lib/jsonCleaner';

const STRING_TRUNCATE = JSON_CLEANER_LIMITS.STRING_TRUNCATE;
const COLLAPSE_THRESHOLD = JSON_CLEANER_LIMITS.COLLAPSE_THRESHOLD;

interface JsonTreeProps {
  value: unknown;
  /** Root path, e.g. '$'. Children add keys. */
  path?: string;
  /** Optional label for the root (default: 'root'). */
  label?: string;
}

export function JsonTree({ value, path = '$', label = 'root' }: JsonTreeProps) {
  return (
    <div className="font-mono text-[12px] leading-5">
      <Node value={value} path={path} label={label} isLast={true} />
    </div>
  );
}

interface NodeProps {
  value: unknown;
  path: string;
  label: string;
  isLast: boolean;
}

function Node({ value, path, label, isLast }: NodeProps) {
  if (value === null) {
    return <PrimitiveToken label={label} path={path}><span className="text-zinc-500">null</span></PrimitiveToken>;
  }
  if (typeof value === 'boolean') {
    return (
      <PrimitiveToken label={label} path={path}>
        <span className="text-amber-400">{value ? 'true' : 'false'}</span>
      </PrimitiveToken>
    );
  }
  if (typeof value === 'number') {
    return (
      <PrimitiveToken label={label} path={path}>
        <span className="text-sky-400">{String(value)}</span>
      </PrimitiveToken>
    );
  }
  if (typeof value === 'string') {
    return <StringNode value={value} label={label} path={path} />;
  }
  if (Array.isArray(value)) {
    return <ArrayNode value={value} label={label} path={path} />;
  }
  if (typeof value === 'object') {
    return <ObjectNode value={value as Record<string, unknown>} label={label} path={path} />;
  }
  return (
    <PrimitiveToken label={label} path={path}>
      <span className="text-zinc-500">{String(value)}</span>
    </PrimitiveToken>
  );
}

function PrimitiveToken({ label, path, children }: { label: string; path: string; children: ReactNode }) {
  return (
    <div className="flex items-start gap-2" title={path}>
      <span className="text-zinc-500 flex-none">{label}:</span>
      <span className="flex-none">{children}</span>
    </div>
  );
}

function StringNode({ value, label, path }: { value: string; label: string; path: string }) {
  const [expanded, setExpanded] = useState(false);
  const long = value.length > STRING_TRUNCATE;
  const shown = long && !expanded ? value.slice(0, STRING_TRUNCATE) : value;
  return (
    <div className="flex items-start gap-2" title={path}>
      <span className="text-zinc-500 flex-none">{label}:</span>
      <span className="text-emerald-400 break-all">
        {`"${escapeJsx(shown)}`}
        {long && !expanded ? <span className="text-zinc-500">…</span> : null}
        {long ? (
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className="ml-1 text-[10px] uppercase tracking-[0.2em] text-zinc-500 hover:text-zinc-300"
          >
            {expanded ? 'show less' : 'show full'}
          </button>
        ) : null}
      </span>
    </div>
  );
}

function ArrayNode({ value, label, path }: { value: unknown[]; label: string; path: string }) {
  const [expanded, setExpanded] = useState(true);
  const [showAll, setShowAll] = useState(false);
  const long = value.length > COLLAPSE_THRESHOLD;
  const visible = long && !showAll ? value.slice(0, COLLAPSE_THRESHOLD) : value;
  const hidden = value.length - visible.length;
  return (
    <details open={expanded} className="ml-4 border-l border-zinc-800/60 pl-3">
      <summary
        className="cursor-pointer select-none text-zinc-400"
        onClick={(e) => { e.preventDefault(); setExpanded((v) => !v); }}
        title={path}
      >
        <span className="text-zinc-500">{label}:</span>{' '}
        <span className="text-zinc-500">Array[{value.length}]</span>
      </summary>
      <div className="mt-1 space-y-0.5">
        {visible.map((item, i) => (
          <Node
            key={i}
            value={item}
            path={`${path}[${i}]`}
            label={`${i}`}
            isLast={i === visible.length - 1}
          />
        ))}
        {long && !showAll ? (
          <button
            type="button"
            onClick={() => setShowAll(true)}
            className="text-[10px] uppercase tracking-[0.2em] text-zinc-500 hover:text-zinc-300"
          >
            show {hidden} more
          </button>
        ) : null}
      </div>
    </details>
  );
}

function ObjectNode({ value, label, path }: { value: Record<string, unknown>; label: string; path: string }) {
  const [expanded, setExpanded] = useState(true);
  const [showAll, setShowAll] = useState(false);
  const entries = Object.entries(value);
  const long = entries.length > COLLAPSE_THRESHOLD;
  const visible = long && !showAll ? entries.slice(0, COLLAPSE_THRESHOLD) : entries;
  const hidden = entries.length - visible.length;
  return (
    <details open={expanded} className="ml-4 border-l border-zinc-800/60 pl-3">
      <summary
        className="cursor-pointer select-none text-zinc-400"
        onClick={(e) => { e.preventDefault(); setExpanded((v) => !v); }}
        title={path}
      >
        <span className="text-zinc-500">{label}:</span>{' '}
        <span className="text-zinc-500">Object {'{'}
          {Object.keys(value).length} keys{'}'}</span>
      </summary>
      <div className="mt-1 space-y-0.5">
        {visible.map(([k, v], i) => (
          <Node
            key={k}
            value={v}
            path={`${path}.${k}`}
            label={k}
            isLast={i === visible.length - 1}
          />
        ))}
        {long && !showAll ? (
          <button
            type="button"
            onClick={() => setShowAll(true)}
            className="text-[10px] uppercase tracking-[0.2em] text-zinc-500 hover:text-zinc-300"
          >
            show {hidden} more
          </button>
        ) : null}
      </div>
    </details>
  );
}

// Escape `<` so user-supplied strings render as text, not HTML.
function escapeJsx(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}