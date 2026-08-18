// scripts/check-doc-sync.ts
//
// Mandatory post-spec check. Verifies that the documentation in `.trae/specs/*/`
// and the repo-root docs (`AGENTS.md`, `CONTRIBUTING.md`) still match the
// codebase on disk.
//
// What it checks:
//   1. File paths    — e.g. `src/lib/db.ts`, `migrations/0001_init.sql`
//   2. Env vars      — e.g. REDIS_URL, CRM_LATENCY_MS
//   3. npm scripts   — e.g. `npm run dev`, `npm run seed`
//   4. HTTP routes   — e.g. /api/imports, /api/crm/users
//   5. TS identifiers — e.g. getJob, MockCrmClient
//
// Status per row: OK | DRIFT | MISSING. Exits 0 on all-OK, 1 otherwise.
//
// Usage:  npx tsx scripts/check-doc-sync.ts
//
// Extend by adding another `extract…` function and another loop at the bottom.

import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();

function listSpecDocs(): string[] {
  const specsDir = path.join(ROOT, '.trae', 'specs');
  if (!fs.existsSync(specsDir)) return [];
  const out: string[] = [];
  for (const changeId of fs.readdirSync(specsDir)) {
    const sub = path.join(specsDir, changeId);
    if (!fs.statSync(sub).isDirectory()) continue;
    for (const name of ['spec.md', 'tasks.md', 'checklist.md']) {
      const p = path.join(sub, name);
      if (fs.existsSync(p)) out.push(path.relative(ROOT, p));
    }
  }
  return out;
}

const DOC_PATHS: string[] = [
  'AGENTS.md',
  'CONTRIBUTING.md',
  ...listSpecDocs(),
];

interface Row {
  check: string;
  status: 'OK' | 'DRIFT' | 'MISSING';
  where: string;
  action: string;
}

function readDoc(rel: string): string {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}

// Source files to scan for definitions / usages. We must allowlist specific
// dotfiles (e.g. `.env.example`) so the source walker doesn't skip them.
const SOURCE_GLOBS = [
  'src/**/*.ts',
  'src/**/*.tsx',
  'worker.ts',
  'migrations/*.sql',
  '.env.example',
  'package.json',
  'docker-compose.yml',
];

const DOTFILE_ALLOWLIST = new Set(['.env.example', '.gitignore', '.dockerignore', '.gitattributes']);

function listSourceFiles(): string[] {
  const out: string[] = [];
  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.isDirectory()) {
        if (
          entry.name === 'node_modules' ||
          entry.name === '.next' ||
          entry.name === 'data' ||
          entry.name === '.git'
        ) continue;
        walk(path.join(dir, entry.name));
      } else {
        const p = path.join(dir, entry.name);
        if (entry.name.startsWith('.') && !DOTFILE_ALLOWLIST.has(entry.name)) continue;
        if (SOURCE_GLOBS.some((g) => matchGlob(p, g))) out.push(p);
      }
    }
  };
  walk(ROOT);
  return out;
}

function matchGlob(filePath: string, pattern: string): boolean {
  // Patterns may be relative paths (e.g. `src/**/*.ts`) OR basenames
  // (e.g. `.env.example`, `worker.ts`). Match if the file's full path
  // matches the pattern OR if the file's basename matches the pattern.
  const escaped = pattern
    .replace(/[.+^${}()|[\]\\]/g, '\\$&')
    .replace(/\*\*/g, '::GS::')
    .replace(/\*/g, '[^/]*')
    .replace(/::GS::/g, '.*');
  const fullRe = new RegExp('^' + escaped + '$');
  const baseRe = new RegExp('(^|/)' + escaped + '$');
  return fullRe.test(filePath) || baseRe.test(filePath);
}

const sourceFiles = listSourceFiles();
const sourceContents = new Map<string, string>();
for (const f of sourceFiles) {
  try {
    sourceContents.set(f, fs.readFileSync(f, 'utf8'));
  } catch {
    // unreadable; skip
  }
}

function grepSource(re: RegExp): { file: string; line: number; text: string }[] {
  const hits: { file: string; line: number; text: string }[] = [];
  for (const [file, content] of sourceContents) {
    const lines = content.split('\n');
    for (let i = 0; i < lines.length; i += 1) {
      const m = re.exec(lines[i]!);
      if (m) hits.push({ file: path.relative(ROOT, file), line: i + 1, text: lines[i]! });
    }
  }
  return hits;
}

// --- Code-fence stripping ---------------------------------------------------

function stripCodeFences(doc: string): string {
  return doc.replace(/```[\s\S]*?```/g, '');
}

// --- Extractors -------------------------------------------------------------

// Known root-level files. Anything else at the root with a single basename is
// not a "path" we want to check.
const ROOT_BASENAMES = new Set(
  fs
    .readdirSync(ROOT)
    .filter((f) => !fs.statSync(path.join(ROOT, f)).isDirectory())
    .map((f) => f),
);

const PATH_PREFIXES = ['src/', 'scripts/', 'skills/', 'migrations/', 'data/', 'public/', 'tests/', 'test/', 'worker.ts', '.trae/'];

function looksLikePath(candidate: string): boolean {
  if (candidate.startsWith('./') || candidate.startsWith('../')) return true;
  if (PATH_PREFIXES.some((p) => candidate.startsWith(p))) return true;
  if (ROOT_BASENAMES.has(candidate)) return true;
  return false;
}

const PATH_RE = /`([A-Za-z0-9_\-./]+\.[A-Za-z0-9]{1,5})`/g;

// Also match markdown link targets, including `file://` URLs.
const PATH_LINK_RE = /\[[^\]]+\]\((?:file:\/\/\/)?([A-Za-z0-9_\-./]+\.[A-Za-z0-9]{1,5})\)/g;

function extractFilePaths(doc: string): string[] {
  const out = new Set<string>();
  const text = stripCodeFences(doc);
  let m: RegExpExecArray | null;
  PATH_RE.lastIndex = 0;
  while ((m = PATH_RE.exec(text)) !== null) {
    const candidate = m[1]!;
    if (candidate.startsWith('node:')) continue;
    if (candidate.includes(' ')) continue;
    if (/^\d+(\.\d+)?$/.test(candidate)) continue;
    if (!looksLikePath(candidate)) continue;
    out.add(candidate);
  }
  // Markdown link targets. For `file://` URLs, strip everything up to the
  // repo-relative path. We do this by finding the longest trailing segment
  // that still `looksLikePath` a repo path.
  PATH_LINK_RE.lastIndex = 0;
  while ((m = PATH_LINK_RE.exec(text)) !== null) {
    const raw = m[1]!;
    // Try the whole thing first (works for `path` and `dir/sub/path.ts`).
    let candidate = raw;
    // For absolute paths / `file://` URLs, try increasingly shorter suffixes
    // until one looks like a repo path.
    if (!looksLikePath(candidate) && (raw.includes('/') || raw.startsWith('Users/') || raw.startsWith('/'))) {
      const parts = raw.split('/');
      for (let i = 1; i < parts.length; i += 1) {
        const suffix = parts.slice(i).join('/');
        if (looksLikePath(suffix)) { candidate = suffix; break; }
      }
    }
    if (candidate.startsWith('node:')) continue;
    if (candidate.includes(' ')) continue;
    if (/^\d+(\.\d+)?$/.test(candidate)) continue;
    if (!looksLikePath(candidate)) continue;
    out.add(candidate);
  }
  return Array.from(out);
}

const ENV_STOP = new Set([
  'OK', 'DRIFT', 'MISSING', 'STALE', 'PONG', 'SQLITE_BUSY', 'BATCH_SIZE',
  'GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS', 'HEAD',
  'HTTP', 'HTTPS', 'URL', 'URI', 'UUID', 'ID', 'JSON', 'YAML', 'HTML', 'CSS',
  'API', 'CLI', 'CRUD', 'CI', 'CD', 'QA', 'UI', 'UX', 'SDK', 'TBD', 'TODO',
  'TBC', 'FYI', 'IMO', 'IMHO', 'TLDR', 'TLDR;', 'TLDR:', 'EOF', 'EOL',
  'PR', 'MR', 'PRs', 'MVP', 'POC', 'EOF', 'MVP', 'PONG', 'PONG', 'OK',
  'MIME', 'MIME_TYPE', 'UTF', 'UTF8', 'UTF16', 'BOM', 'LF', 'CRLF',
  // XXXX is the placeholder in JSON-escape sequences (`\uXXXX`).
  'XXXX',
  // JSON-token-type names that look like screaming-snake-case env vars
  // but are actually discriminated union members in src/lib/jsonCleaner.ts.
  'STRING', 'NUMBER', 'TRUE', 'FALSE', 'NULL',
  'OBJECT_START', 'OBJECT_END', 'ARRAY_START', 'ARRAY_END',
  'COLON', 'COMMA', 'EOF', 'UNKNOWN',
]);

function extractEnvVars(doc: string): string[] {
  const out = new Set<string>();
  const text = stripCodeFences(doc);
  const re = /`([A-Z][A-Z0-9_]{2,})`/g;
  let m: RegExpExecArray | null;
  re.lastIndex = 0;
  while ((m = re.exec(text)) !== null) {
    const v = m[1]!;
    if (ENV_STOP.has(v)) continue;
    if (!/_/.test(v) && v.length < 4) continue;
    out.add(v);
  }
  return Array.from(out);
}

function extractNpmScripts(doc: string): string[] {
  const out = new Set<string>();
  const text = stripCodeFences(doc);
  // Only `npm run <name>`. Bare `npm install` is not an npm script.
  const re = /`npm\s+run\s+([a-z][a-z0-9:-]*)`/g;
  let m: RegExpExecArray | null;
  re.lastIndex = 0;
  while ((m = re.exec(text)) !== null) out.add(m[1]!);
  return Array.from(out);
}

function extractRoutes(doc: string): string[] {
  const out = new Set<string>();
  const text = stripCodeFences(doc);
  const re = /`(\/(?:api|imports|_app|_document)\/[A-Za-z0-9_\-.\[\]:?&=]*)`/g;
  let m: RegExpExecArray | null;
  re.lastIndex = 0;
  while ((m = re.exec(text)) !== null) out.add(m[1]!);
  return Array.from(out);
}

const IDENT_STOP = new Set([
  // Generic English / project-y words
  'sdd', 'develop', 'main', 'master', 'feature', 'bugfix', 'hotfix',
  'release', 'v1', 'v2', 'v0', 'next', 'react', 'vue', 'node', 'ts', 'tsx',
  'npm', 'npx', 'tsx', 'ts', 'js', 'json', 'md', 'sql', 'css', 'html',
  'localhost', 'port', 'root', 'cwd', 'path', 'file', 'dir', 'docs',
  'skill', 'skills', 'spec', 'specs', 'task', 'tasks', 'checklist',
  'agent', 'agents', 'system', 'test', 'tests', 'lint', 'linted',
  'workflow', 'commit', 'commits', 'branch', 'branches', 'merge', 'pr',
  'fetch', 'timeout', 'concurrency', 'queue', 'event', 'stream',
  'node', 'npm', 'npx', 'worker', 'web', 'api', 'cli', 'crm',
  'formdata', 'multipart', 'boundary', 'charset', 'utf', 'utf8',
  // JS / Node / DOM globals
  'setTimeout', 'setInterval', 'clearTimeout', 'clearInterval',
  'console', 'process', 'globalThis', 'window', 'document',
  'localStorage', 'sessionStorage', 'history', 'location',
  'pageSize', 'pageNumber', 'searchParams',
  'recovered', 'removed', 'recovered', 'recovered',
  // Field names from the test.json JSON fixture used by the json-cleaner
  // acceptance test. They're not exported TS identifiers but the spec
  // references them.
  'criterias', 'feedback', 'automated', 'staff', 'attachments', 'rubric', 'scoring_method',
  'Promise', 'Array', 'Map', 'Set', 'Error', 'Date', 'JSON', 'Math',
  'Object', 'Function', 'RegExp', 'Buffer', 'EventSource', 'MessageEvent',
  'NextApiRequest', 'NextApiResponse', 'ConnectionOptions', 'QueueEvents',
  'Queue', 'ServerResponse', 'IncomingMessage', 'BetterSqlite3',
  'Database', 'Statement', 'Transaction', 'Row', 'Column',
  'Component', 'ReactNode', 'ReactElement', 'ChangeEvent', 'DragEvent',
  // JSON-token-type names that look like screaming-snake-case env vars but
  // are actually discriminated union members in jsonCleaner.ts.
  'STRING', 'NUMBER', 'TRUE', 'FALSE', 'NULL',
  'OBJECT_START', 'OBJECT_END', 'ARRAY_START', 'ARRAY_END',
  'COLON', 'COMMA', 'EOF', 'UNKNOWN', 'CLEANED', 'EDITED', 'PARSED',
  // Common third-party
  'zod', 'lucide', 'nanoid', 'csv-parse', 'ioredis', 'bullmq',
  'better-sqlite3', 'next', 'react', 'tailwind', 'tailwindcss',
  'typescript', 'eslint', 'concurrently', 'tsx', 'docker', 'redis',
  // Common filenames / dirs that aren't identifiers
  'package.json', 'package-lock.json', 'tsconfig.json', 'next.config.js',
  'AGENTS.md', 'CONTRIBUTING.md', 'README.md', 'CHANGELOG.md',
  'node_modules', 'data', 'src', 'public', 'migrations', 'scripts', 'skills',
  'docker-compose.yml', '.env.example', '.env.local', '.gitignore',
  '.dockerignore', '.gitattributes', 'next-env.d.ts',
  // SQL column / table names that show up in docs but aren't TS exports
  'import_jobs', 'import_rows', 'notifications_outbox',
  'finished_at', 'created_at', 'started_at', 'updated_at', 'sent_at',
  'job_id', 'row_number', 'crm_id', 'external_id',
  'email', 'first_name', 'last_name', 'kind', 'recipient', 'subject', 'body',
  'id', 'name', 'status', 'value', 'count', 'total', 'error', 'message',
  // Method / property names
  'push', 'pop', 'shift', 'unshift', 'map', 'filter', 'reduce', 'forEach',
  'find', 'some', 'every', 'includes', 'indexOf', 'splice', 'slice',
  'concat', 'join', 'split', 'replace', 'trim', 'toLowerCase', 'toUpperCase',
  'parse', 'stringify', 'log', 'warn', 'error', 'info', 'debug',
  'next', 'get', 'set', 'has', 'delete', 'add', 'remove', 'clear', 'size',
  'write', 'read', 'open', 'close', 'end', 'destroy', 'on', 'off', 'emit',
  'all', 'run', 'start', 'stop', 'connect', 'disconnect', 'send', 'recv',
  'use', 'call', 'apply', 'bind', 'then', 'catch', 'finally', 'await',
  'import', 'export', 'require', 'module', 'default', 'class', 'function',
  'const', 'let', 'var', 'if', 'else', 'for', 'while', 'do', 'switch',
  'case', 'break', 'continue', 'return', 'throw', 'try', 'catch', 'finally',
  'new', 'this', 'super', 'extends', 'implements', 'interface', 'type',
  'enum', 'namespace', 'declare', 'public', 'private', 'protected',
  'static', 'readonly', 'async', 'await', 'yield', 'from', 'of', 'in',
  'void', 'never', 'unknown', 'any', 'boolean', 'number', 'string', 'object',
  'symbol', 'bigint',
]);

function extractTsIdentifiers(doc: string): { name: string; line: number }[] {
  const out: { name: string; line: number }[] = [];
  const text = doc;
  const lines = text.split('\n');
  const re = /`([A-Za-z_$][A-Za-z0-9_$]*)`/g;
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]!;
    let m: RegExpExecArray | null;
    re.lastIndex = 0;
    while ((m = re.exec(line)) !== null) {
      const name = m[1]!;
      if (IDENT_STOP.has(name)) continue;
      if (name.length < 3) continue;
      if (/^[A-Z]+$/.test(name)) continue;
      if (/^\d/.test(name)) continue;
      if (name.includes('.')) continue;
      if (name.includes('-')) continue;
      if (name.includes('_')) continue;            // snake_case → SQL column, not TS
      // Context filter: only flag identifiers that look like real symbols.
      const ctxPatterns = [
        new RegExp(`\`${escape(name)}\`\\s+(is|=|:|\\(|\\.|→|->|does|to|was|will|should|must|may|can|cannot|can't|won't)\\b`),
        new RegExp(`\\b(rename|call|function|class|type|interface|export|see|via|using|in|with)\\s+\`${escape(name)}\``),
        new RegExp(`\\\`${escape(name)}\\\`\\s+\\(`),
        new RegExp(`\\\`${escape(name)}\\\`\\s+:`),
      ];
      if (!ctxPatterns.some((p) => p.test(line))) continue;
      out.push({ name, line: i + 1 });
    }
  }
  return out;
}

function escape(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// --- Heuristics for "is this a real TS export?" -----------------------------

// A name is "real" if any of:
//   - it is a top-level export (function/const/class/interface/type)
//   - it is a field of an exported interface: `interface Foo { name: T; ... }`
//   - it is a property of an exported type: `type Foo = { name: T; ... }`
const EXPORT_RE = (name: string) =>
  new RegExp(`export\\s+(?:default\\s+)?(?:async\\s+)?(?:function|const|class|interface|type)\\s+${escape(name)}\\b`);
const INTERFACE_FIELD_RE = (name: string) =>
  // `^` so we don't match inside method bodies; `?\s*:\s*` to catch field
  // declarations (an optional `?` for optional fields, then `:` and the
  // type). The `?` is part of the type-modifier syntax, not a quantifier.
  new RegExp(`(?:^|\\n)\\s*${escape(name)}\\??\\s*:\\s*\\w+`, 'm');

// --- Resolvers --------------------------------------------------------------

function resolveFilePath(candidate: string, fromDoc: string): 'OK' | 'MISSING' {
  const clean = candidate.replace(/^\.\//, '').replace(/^\.\.\//, '');
  const abs = path.isAbsolute(clean) ? clean : path.join(ROOT, clean);
  if (fs.existsSync(abs) && fs.statSync(abs).isFile()) return 'OK';
  const fromDocAbs = path.resolve(path.dirname(path.join(ROOT, fromDoc)), candidate);
  if (fs.existsSync(fromDocAbs) && fs.statSync(fromDocAbs).isFile()) return 'OK';
  return 'MISSING';
}

function resolveEnvVar(name: string): 'OK' | 'DRIFT' {
  if (sourceContents.get(path.join(ROOT, '.env.example'))?.includes(name)) return 'OK';
  if (grepSource(new RegExp(`process\\.env\\.${name}\\b`)).length > 0) return 'OK';
  return 'DRIFT';
}

function resolveNpmScript(name: string): 'OK' | 'DRIFT' {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')) as {
      scripts?: Record<string, string>;
    };
    if (pkg.scripts && Object.prototype.hasOwnProperty.call(pkg.scripts, name)) return 'OK';
    return 'DRIFT';
  } catch {
    return 'DRIFT';
  }
}

function resolveRoute(route: string): 'OK' | 'DRIFT' {
  // Routes may be Next.js pages (file) or directories with index.ts(x).
  const candidates: string[] = [];
  for (const ext of ['.ts', '.tsx']) {
    candidates.push(path.join(ROOT, 'src/pages' + route + ext));
    candidates.push(path.join(ROOT, 'src/pages' + route + '/index' + ext));
  }
  for (const c of candidates) if (fs.existsSync(c)) return 'OK';
  return 'DRIFT';
}

function resolveTsIdentifier(name: string): 'OK' | 'DRIFT' {
  const exportHits = grepSource(EXPORT_RE(name));
  if (exportHits.length > 0) return 'OK';
  // Also accept the name if it's a field of any exported interface/type.
  // Look for patterns like:
  //   export interface CompletionSummary {
  //     transientRetries?: number;
  //     ...
  //   }
  // The regex matches `name<optional>?<colon><type>` at start of line.
  // Then we check whether it's actually inside an exported interface by
  // scanning for an `export interface X {` containing the field.
  const fieldHits = grepSource(INTERFACE_FIELD_RE(name));
  if (fieldHits.length > 0) {
    // Crude but effective: if any line with that field appears within
    // ~12 lines after an `export interface` or `export type` line,
    // call it OK.
    const sourceFiles = Array.from(sourceContents.keys());
    for (const f of sourceFiles) {
      const text = sourceContents.get(f)!;
      const lines = text.split('\n');
      for (let i = 0; i < lines.length; i += 1) {
        if (/^export\s+(interface|type)\s+\w+/.test(lines[i]!)) {
          // Within the next 14 lines, is the field present?
          for (let j = i + 1; j < Math.min(i + 15, lines.length); j += 1) {
            if (/^\}/.test(lines[j]!)) break;
            if (new RegExp(`^\\s*${escape(name)}\\s*\\??\\s*:`).test(lines[j]!)) {
              return 'OK';
            }
          }
        }
      }
    }
  }
  return 'DRIFT';
}

// --- Main loop --------------------------------------------------------------

function buildRows(): Row[] {
  const rows: Row[] = [];

  for (const relDoc of DOC_PATHS) {
    const doc = readDoc(relDoc);

    for (const p of new Set(extractFilePaths(doc))) {
      const status = resolveFilePath(p, relDoc);
      rows.push({
        check: `path \`${p}\``,
        status,
        where: relDoc,
        action: status === 'OK' ? '—' : 'remove the doc reference or create the file',
      });
    }

    for (const v of new Set(extractEnvVars(doc))) {
      const status = resolveEnvVar(v);
      rows.push({
        check: `env var \`${v}\``,
        status,
        where: relDoc,
        action: status === 'OK' ? '—' : 'add the var to .env.example or read process.env.<VAR>, or remove the doc reference',
      });
    }

    for (const s of new Set(extractNpmScripts(doc))) {
      const status = resolveNpmScript(s);
      rows.push({
        check: `npm script \`${s}\``,
        status,
        where: relDoc,
        action: status === 'OK' ? '—' : 'add the script to package.json, or remove the doc reference',
      });
    }

    for (const r of new Set(extractRoutes(doc))) {
      const status = resolveRoute(r);
      rows.push({
        check: `route \`${r}\``,
        status,
        where: relDoc,
        action: status === 'OK' ? '—' : 'add the route file under src/pages, or remove the doc reference',
      });
    }

    const idLines = new Map<string, number>();
    for (const { name, line } of extractTsIdentifiers(doc)) {
      if (!idLines.has(name)) idLines.set(name, line);
    }
    for (const [id, line] of idLines) {
      const status = resolveTsIdentifier(id);
      const codeHits = grepSource(EXPORT_RE(id));
      const codeHint =
        codeHits.length === 0
          ? 'no exported symbol in src/'
          : `code: ${codeHits[0]!.file}:${codeHits[0]!.line}`;
      rows.push({
        check: `identifier \`${id}\``,
        status,
        where: `doc: ${relDoc}:${line} · ${codeHint}`,
        action: status === 'OK' ? '—' : 'rename the doc to the actual exported name, or restore the export in code',
      });
    }
  }

  return rows;
}

function render(rows: Row[]): string {
  const header = '| Check | Status | Where | Action |';
  const sep = '| --- | --- | --- | --- |';
  const body = rows.map((r) =>
    '| ' +
      [r.check, r.status, r.where, r.action].map((s) => String(s).replace(/\|/g, '\\|')).join(' | ') +
      ' |',
  );
  return [header, sep, ...body].join('\n');
}

const rows = buildRows();
const counts = rows.reduce(
  (acc, r) => {
    acc[r.status] += 1;
    return acc;
  },
  { OK: 0, DRIFT: 0, MISSING: 0 } as Record<'OK' | 'DRIFT' | 'MISSING', number>,
);

console.log(`# codebase-doc-sync report`);
console.log('');
console.log(`Scanned ${DOC_PATHS.length} doc files against the working tree.`);
console.log(`Totals: ${counts.OK} OK · ${counts.DRIFT} DRIFT · ${counts.MISSING} MISSING.`);
console.log('');
console.log(render(rows));

if (counts.DRIFT > 0 || counts.MISSING > 0) {
  console.log('');
  console.log('✘ Non-OK rows found. Fix in the same branch before opening a PR.');
  process.exit(1);
} else {
  console.log('');
  console.log('✓ All checks OK.');
  process.exit(0);
}
