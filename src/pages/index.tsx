import { useRouter } from 'next/router';
import { useState, type ChangeEvent, type DragEvent } from 'react';
import { UploadCloud, FileSpreadsheet, ArrowRight, Check } from 'lucide-react';
import { Layout } from '@/components/Layout';

const EXPECTED_COLUMNS = ['email', 'first_name', 'last_name', 'external_id'];

export default function Home() {
  const router = useRouter();
  const [file, setFile] = useState<File | null>(null);
  const [dragging, setDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);

  function pickFile(f: File | null) {
    setError(null);
    if (!f) {
      setFile(null);
      return;
    }
    if (!f.name.toLowerCase().endsWith('.csv')) {
      setError('Only .csv files are accepted.');
      setFile(null);
      return;
    }
    setFile(f);
  }

  function onInputChange(e: ChangeEvent<HTMLInputElement>) {
    pickFile(e.target.files?.[0] ?? null);
  }

  function onDrop(e: DragEvent<HTMLLabelElement>) {
    e.preventDefault();
    setDragging(false);
    pickFile(e.dataTransfer.files?.[0] ?? null);
  }

  async function submit() {
    if (!file || uploading) return;
    setUploading(true);
    setError(null);
    setProgress(0);

    try {
      // XHR gives us real upload progress; fetch() doesn't.
      const xhr = new XMLHttpRequest();
      xhr.open('POST', '/api/imports');
      xhr.upload.onprogress = (evt) => {
        if (evt.lengthComputable) {
          setProgress(Math.round((evt.loaded / evt.total) * 100));
        }
      };
      xhr.onerror = () => {
        setError('Network error during upload.');
        setUploading(false);
      };
      const promise = new Promise<{ jobId: string }>((resolve, reject) => {
        xhr.onload = () => {
          if (xhr.status >= 200 && xhr.status < 300) {
            try {
              resolve(JSON.parse(xhr.responseText));
            } catch (e) {
              reject(e);
            }
          } else {
            try {
              const body = JSON.parse(xhr.responseText);
              reject(new Error(body.error || `Upload failed (${xhr.status})`));
            } catch {
              reject(new Error(`Upload failed (${xhr.status})`));
            }
          }
        };
      });

      const fd = new FormData();
      fd.append('file', file);
      xhr.send(fd);

      const { jobId } = await promise;
      router.push(`/imports/${jobId}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Upload failed');
      setUploading(false);
    }
  }

  return (
    <Layout>
      <section className="max-w-3xl animate-fade-in">
        <div className="text-[11px] uppercase tracking-[0.3em] text-zinc-500">CSV import pipeline</div>
        <h1 className="mt-2 text-3xl sm:text-4xl font-semibold text-zinc-50">
          Drop a CSV, sync to CRM, watch it land.
        </h1>
        <p className="mt-3 text-zinc-400 max-w-2xl">
          Each row is processed by a background worker and pushed through the third-party CRM
          API. Live progress appears on the next page.
        </p>
      </section>

      <section className="mt-10 grid grid-cols-1 md:grid-cols-3 gap-6">
        <div className="md:col-span-2 space-y-4">
          <label
            htmlFor="csv-input"
            onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
            onDragLeave={() => setDragging(false)}
            onDrop={onDrop}
            className={[
              'flex flex-col items-center justify-center gap-3 rounded-md border-2 border-dashed px-6 py-14 text-center transition-colors',
              dragging
                ? 'border-accent-ok/60 bg-accent-ok/5'
                : 'border-zinc-800 bg-zinc-900/30 hover:border-zinc-700',
            ].join(' ')}
          >
            <UploadCloud className="h-6 w-6 text-zinc-400" aria-hidden />
            <div className="text-zinc-200">
              {file ? (
                <span className="font-mono">{file.name}</span>
              ) : (
                <>
                  <span className="font-medium">Drop a CSV here</span>
                  <span className="text-zinc-500"> or click to browse</span>
                </>
              )}
            </div>
            <div className="text-[11px] uppercase tracking-[0.2em] text-zinc-500">
              {file ? `${(file.size / 1024).toFixed(1)} KB` : 'max 1 file · .csv'}
            </div>
            <input
              id="csv-input"
              type="file"
              accept=".csv,text/csv"
              className="sr-only"
              onChange={onInputChange}
              disabled={uploading}
            />
          </label>

          {uploading ? (
            <div className="h-2 w-full rounded-sm border border-zinc-800 bg-zinc-900/60 overflow-hidden">
              <div
                className="h-full bg-accent-warn bg-[length:32px_32px] bg-[linear-gradient(45deg,rgba(0,0,0,0.15)_25%,transparent_25%,transparent_50%,rgba(0,0,0,0.15)_50%,rgba(0,0,0,0.15)_75%,transparent_75%,transparent)] animate-stripe transition-[width] duration-150"
                style={{ width: `${progress}%` }}
              />
            </div>
          ) : null}

          {error ? (
            <div className="rounded border border-accent-fail/40 bg-accent-fail/10 px-3 py-2 text-sm text-accent-fail">
              {error}
            </div>
          ) : null}

          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={submit}
              disabled={!file || uploading}
              className="inline-flex items-center gap-2 rounded-md border border-zinc-700 bg-zinc-100 px-4 py-2 text-sm font-medium text-zinc-900 hover:bg-white disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {uploading ? 'Uploading…' : 'Start import'}
              {!uploading ? <ArrowRight className="h-4 w-4" /> : null}
            </button>
          </div>
        </div>

        <aside className="rounded-md border border-zinc-800 bg-zinc-900/30 p-4 space-y-3">
          <div className="text-[10px] uppercase tracking-[0.2em] text-zinc-500">expected columns</div>
          <ul className="space-y-1.5 text-sm">
            {EXPECTED_COLUMNS.map((c) => (
              <li key={c} className="flex items-center gap-2 font-mono text-zinc-300">
                <Check className="h-3.5 w-3.5 text-accent-ok" />
                {c}
              </li>
            ))}
          </ul>
          <div className="border-t border-zinc-800 pt-3 text-[11px] uppercase tracking-[0.2em] text-zinc-500 flex items-center gap-2">
            <FileSpreadsheet className="h-3.5 w-3.5" />
            header row required
          </div>
        </aside>
      </section>
    </Layout>
  );
}
