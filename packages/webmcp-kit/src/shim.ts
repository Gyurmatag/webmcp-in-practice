/// <reference types="webmcp-types" />

/**
 * Feature detection. `document.modelContext` is the current entry point;
 * `navigator.modelContext` is deprecated since Chrome 150 and kept only for older builds.
 */
export function getModelContext(): WebMCP.ModelContext | undefined {
  if (typeof document === 'undefined') return undefined;
  const legacy = (globalThis.navigator as unknown as { modelContext?: WebMCP.ModelContext } | undefined)?.modelContext;
  return document.modelContext ?? legacy;
}

export function isWebMCPAvailable(): boolean {
  return typeof getModelContext()?.registerTool === 'function';
}

/** Declarative forms: the SubmitEvent gains `agentInvoked` and `respondWith()`. */
export interface AgentSubmitEvent extends SubmitEvent {
  readonly agentInvoked?: boolean;
  respondWith?(result: Promise<unknown>): void;
}
