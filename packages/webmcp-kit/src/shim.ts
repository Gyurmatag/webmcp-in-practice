/// <reference types="webmcp-types" />

/**
 * Feature detection. `document.modelContext` is the entry point (`navigator.modelContext` was removed in Chrome 152).
 * Undefined on the server and without WebMCP. Under `Permissions-Policy: tools=()` it exists, but registerTool rejects.
 */
export function getModelContext(): WebMCP.ModelContext | undefined {
  if (typeof document === 'undefined') return undefined;
  return document.modelContext;
}

export function isWebMCPAvailable(): boolean {
  return typeof getModelContext()?.registerTool === 'function';
}

/**
 * False under `Permissions-Policy: tools=()`, where registerTool rejects: such a page registers nothing. Builds whose
 * policy list doesn't know `tools` yet count as allowed.
 */
export function toolsAllowed(): boolean {
  if (typeof document === 'undefined') return false;
  const policy = (document as Document & { featurePolicy?: { features(): string[]; allowsFeature(feature: string): boolean } }).featurePolicy;
  return policy?.features().includes('tools') ? policy.allowsFeature('tools') : true;
}

/** Declarative forms: the SubmitEvent gains `agentInvoked` and `respondWith()`. */
export interface AgentSubmitEvent extends SubmitEvent {
  readonly agentInvoked?: boolean;
  respondWith?(result: Promise<unknown>): void;
}
