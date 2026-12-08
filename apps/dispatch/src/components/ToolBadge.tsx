'use client';

import { getModelContext } from '@webmcp-in-practice/webmcp-kit';
import { useEffect, useState } from 'react';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';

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
      <span className="flex h-7 shrink-0 items-center rounded-full px-3 text-xs font-semibold whitespace-nowrap text-white/55 ring-1 ring-white/20" title="This browser does not expose WebMCP">
        WebMCP off
      </span>
    );

  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          className="flex h-7 shrink-0 items-center gap-2 rounded-full bg-transparent px-3 text-xs font-bold whitespace-nowrap text-white ring-1 ring-white/20 outline-none transition-[transform,background-color] hover:bg-white/8 focus-visible:ring-2 focus-visible:ring-white/60 active:scale-[0.97]"
          data-testid="tool-badge"
        >
          <span className="size-2 rounded-full bg-green" />
          WebMCP · {tools.length} {tools.length === 1 ? 'tool' : 'tools'}
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" sideOffset={8} className="w-80 gap-0 rounded-xl p-0">
        <div className="border-b px-4 py-3">
          <div className="text-sm font-bold">Tools on this page</div>
          <div className="text-xs text-muted-foreground">What an assistant in this browser can call here</div>
        </div>
        {tools.length === 0 ? (
          <div className="px-4 py-3 text-sm text-muted-foreground">None</div>
        ) : (
          <ul className="space-y-0.5 p-2">
            {tools.map((t) => (
              <li key={t.name} className="flex items-baseline justify-between gap-3 rounded-md px-2 py-1.5">
                <span className="font-mono text-sm">{t.name}</span>
                <span className="text-2xs text-muted-foreground">{tags(t.annotations)}</span>
              </li>
            ))}
          </ul>
        )}
      </PopoverContent>
    </Popover>
  );
}
