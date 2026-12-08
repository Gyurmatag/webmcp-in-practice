/**
 * Character budgets from Chrome's WebMCP guidance, "Set character budgets" in
 * https://developer.chrome.com/docs/ai/webmcp/secure-tools (recommended limits; the page says they may change).
 */
export const BUDGETS = {
  name: 30,
  description: 500,
  paramDescription: 150,
  output: 1500,
} as const;

export function checkToolBudgets(tool: { name: string; description: string; inputSchema?: object }): string[] {
  const problems: string[] = [];
  if (!/^[a-z][a-z0-9]*(_[a-z0-9]+)+$/.test(tool.name)) problems.push(`name "${tool.name}" is not verb_noun snake_case`);
  if (tool.name.length > BUDGETS.name) problems.push(`name is ${tool.name.length} chars (max ${BUDGETS.name})`);
  if (tool.description.length > BUDGETS.description)
    problems.push(`description is ${tool.description.length} chars (max ${BUDGETS.description})`);
  const props = (tool.inputSchema as { properties?: Record<string, { description?: string }> } | undefined)?.properties ?? {};
  for (const [key, prop] of Object.entries(props)) {
    const length = prop.description?.length ?? 0;
    if (length > BUDGETS.paramDescription)
      problems.push(`param "${key}" description is ${length} chars (max ${BUDGETS.paramDescription})`);
  }
  return problems;
}
