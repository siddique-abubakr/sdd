import Link from 'next/link';
import type { ReactNode } from 'react';

export function Layout({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-screen flex flex-col">
      <header className="border-b border-zinc-800/80 bg-zinc-950/80 backdrop-blur supports-[backdrop-filter]:bg-zinc-950/60">
        <div className="mx-auto max-w-6xl px-6 h-14 flex items-center justify-between">
          <Link
            href="/"
            className="flex items-center gap-2 text-zinc-100 hover:text-white"
            aria-label="sdd home"
          >
            <span className="font-mono text-[10px] tracking-[0.2em] text-zinc-500">SDD</span>
            <span className="font-medium">/ admin</span>
          </Link>
          <span className="hidden sm:inline text-[11px] uppercase tracking-[0.2em] text-zinc-500">
            internal
          </span>
        </div>
      </header>
      <main className="flex-1">
        <div className="mx-auto max-w-6xl px-6 py-10">{children}</div>
      </main>
      <footer className="border-t border-zinc-800/80">
        <div className="mx-auto max-w-6xl px-6 h-12 flex items-center text-[11px] uppercase tracking-[0.2em] text-zinc-600">
          sdd · csv import pipeline
        </div>
      </footer>
    </div>
  );
}
