export interface Metrics {
  /** All prompt tokens the model processed: uncached input + cache reads + cache writes. */
  input_tokens?: number;
  output_tokens?: number;
  total_tokens?: number;
  duration_ms?: number;
  /** Agentic turns as the CLI reports them (`num_turns`). */
  turns?: number;
  cost_usd?: number;
  /** Distinct model responses seen in the stream (a cross-check for `turns`). */
  api_calls?: number;
}

export interface AgentOutcome {
  finalText: string;
  metrics: Metrics;
  error: string | null;
  /** Abort the whole benchmark (bad config, no login): the run says nothing about the agent. */
  fatal?: boolean;
  /** Infrastructure hiccup (rate limit, overload): run the item again instead of recording a failure. */
  retryable?: boolean;
  toolCalls: string[];
  agentTools?: string[];
  model?: string;
}

export interface AgentContext {
  mode: 'A' | 'B';
  taskId: number;
  prompt: string;
  baseUrl: string;
  cdpUrl: string;
  runDir: string;
  mcpConfigPath: string;
}

export type Agent = (ctx: AgentContext) => Promise<AgentOutcome>;
