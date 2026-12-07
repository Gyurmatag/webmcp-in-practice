'use client';

import { getModelContext } from '@webmcp-in-practice/webmcp-kit';
import { useEffect, useState } from 'react';

type Listed = { name: string; annotations: WebMCP.ToolAnnotations | null };

function tags(a: WebMCP.ToolAnnotations | null): string {
  const t: string[] = [];
  if (a?.readOnlyHint) t.push('read-only');
  if (a?.consequentialHint) t.push('consequential');
  if (a?.untrustedContentHint) t.push('untrusted');
  return t.join(' · ');
}

/** "WebMCP · 4 tools": the current page's tools. Follows toolchange, so it changes with the route and the role. */
export function ToolBadge() {
  const [tools, setTools] = useState<Listed[] | null>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const mc = getModelContext();
    if (!mc || typeof mc.getTools !== 'function') return;
    let alive = true;
    const refresh = () =>
      mc
        .getTools()
        .then((list) => alive && setTools(list.map((t) => ({ name: t.name, annotations: t.annotations })).sort((a, b) => a.name.localeCompare(b.name))))
        .catch(() => alive && setTools([]));
    refresh();
    mc.addEventListener('toolchange', refresh);
    const timer = setInterval(refresh, 1000); // declarative forms can appear without a toolchange in older builds
    return () => {
      alive = false;
      clearInterval(timer);
      mc.removeEventListener('toolchange', refresh);
    };
  }, []);

  if (tools === null)
    return (
      <span className="rounded-full border border-white/25 px-3 py-1 text-xs font-semibold text-white/60" title="This browser does not expose WebMCP">
        WebMCP off
      </span>
    );

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="flex items-center gap-2 rounded-full bg-white px-3 py-1 text-xs font-bold text-navy"
        data-testid="tool-badge"
      >
        <span className="h-2 w-2 rounded-full bg-green" />
        WebMCP · {tools.length} {tools.length === 1 ? 'tool' : 'tools'}
      </button>
      {open && (
        <div className="absolute top-9 right-0 z-40 w-80 rounded-xl border border-line bg-white p-3 text-sm text-black">
          <div className="mb-2 text-xs font-semibold tracking-wide text-muted uppercase">Tools on this page</div>
          {tools.length === 0 ? (
            <div className="text-muted">None</div>
          ) : (
            <ul className="space-y-1.5">
              {tools.map((t) => (
                <li key={t.name} className="flex items-baseline justify-between gap-3">
                  <span className="font-mono text-[13px]">{t.name}</span>
                  <span className="text-[11px] text-muted">{tags(t.annotations)}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
