'use client';

import { useLayoutEffect, useState, type RefObject } from 'react';
import { trackRegistration } from './readiness';
import { getModelContext, toolsAllowed } from './shim';

/**
 * Register tools while the component is mounted; abort (unregister) on unmount. All or nothing: if one registration
 * fails, the batch is rolled back, so no half of a workflow stays callable (Chrome's WebMCP best practices).
 * Keep `tools` stable (useMemo): a new array re-registers, as one batch.
 */
export function useWebMCPTools(tools: WebMCP.ModelContextTool[]): void {
  // A layout effect runs in the same task as React's DOM commit, so imperative tools and declarative forms
  // (useToolForm) appear and go together: one change of the page's tool list per state change.
  useLayoutEffect(() => {
    committed = true;
    const modelContext = getModelContext();
    if (!modelContext || !toolsAllowed()) return; // no WebMCP: the page works the same without tools
    const controller = new AbortController();
    const batch = Promise.all(tools.map((tool) => modelContext.registerTool(tool, { signal: controller.signal }))).catch((e) => {
      if (controller.signal.aborted) return; // we unregistered first (unmount or a new set): expected
      controller.abort(); // roll back the tools that did register
      console.error(e);
    });
    trackRegistration(batch);
    return () => controller.abort(); // unmount or a new set → these tools are gone
  }, [tools]);
}

/** Set after the first commit with tools: from then on, forms are created on the client and can carry their tool attributes. */
let committed = false;
const hydrated = () => committed || (typeof document !== 'undefined' && document.documentElement.dataset.webmcpHydrated === '1');
const toolsOn = () => !!getModelContext() && toolsAllowed();
/** Which effect run set a form's attributes, so a late cleanup never removes what a newer run set. */
const owner = new WeakMap<HTMLFormElement, object>();

export interface ToolFormProps {
  toolname?: string;
  tooldescription?: string;
}

/**
 * A declarative tool form that appears in the same commit as the page's other tools. Spread the returned props on
 * the <form>, and keep that one <form> element for as long as the hook runs. Pass null for no tool (e.g. a guest).
 * Without WebMCP the form is a plain form.
 * - A form mounted after hydration (a step or route change) gets `toolname` from React when it is created: Chrome
 *   registers a form inserted with its attributes at once, so the old step's form and the new one swap in one go.
 * - A form in the server-rendered page gets them in a layout effect instead, with the imperative tools
 *   (useWebMCPTools): in the HTML it would register on its own, before hydration and before the other tools.
 */
export function useToolForm(form: RefObject<HTMLFormElement | null>, tool: { name: string; description: string } | null): ToolFormProps {
  const [atCreation] = useState(() => hydrated() && toolsOn());
  const name = tool?.name;
  const description = tool?.description;
  useLayoutEffect(() => {
    committed = true;
    const el = form.current;
    if (!el || !name || !description || !toolsOn()) return;
    // React created the form with them (the usual case after hydration): nothing to do. Otherwise (a server-rendered
    // form, or one React hydrated without them) set them here.
    if (atCreation && el.getAttribute('toolname') === name && el.getAttribute('tooldescription') === description) return;
    const token = {};
    owner.set(el, token);
    el.setAttribute('toolname', name);
    el.setAttribute('tooldescription', description);
    return () => {
      // After the commit, and only if this run still owns them and the form stayed on the page (the tool was taken
      // away). A form that React removes goes with its attributes, in the same step as its successor appears.
      queueMicrotask(() => {
        if (owner.get(el) !== token || !el.isConnected) return;
        owner.delete(el);
        el.removeAttribute('toolname');
        el.removeAttribute('tooldescription');
      });
    };
  }, [atCreation, form, name, description]);
  return atCreation && name && description ? { toolname: name, tooldescription: description } : {};
}
