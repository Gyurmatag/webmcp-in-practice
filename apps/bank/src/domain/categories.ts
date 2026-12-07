export const CATEGORIES = [
  'groceries', 'restaurants', 'coffee', 'transport', 'subscriptions', 'utilities', 'housing',
  'shopping', 'health', 'entertainment', 'travel', 'savings', 'income', 'transfers',
] as const;

const ALIASES: Record<string, string> = {
  grocery: 'groceries', groceries: 'groceries', supermarket: 'groceries', food: 'groceries',
  restaurant: 'restaurants', restaurants: 'restaurants', dining: 'restaurants', 'eating out': 'restaurants', lunch: 'restaurants',
  coffee: 'coffee', cafe: 'coffee', 'coffee shop': 'coffee',
  transport: 'transport', fuel: 'transport', petrol: 'transport', gas: 'transport', taxi: 'transport',
  subscription: 'subscriptions', subscriptions: 'subscriptions',
  utility: 'utilities', utilities: 'utilities', bills: 'utilities',
  rent: 'housing', housing: 'housing',
  shopping: 'shopping', health: 'health', pharmacy: 'health',
  entertainment: 'entertainment', travel: 'travel', savings: 'savings',
  income: 'income', salary: 'income',
};

/** "Restaurant", "eating out" → "restaurants". Undefined when the text is not a category. */
export function toCategory(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  return ALIASES[raw.trim().toLowerCase()];
}

export function categoryLabel(category: string): string {
  return category.charAt(0).toUpperCase() + category.slice(1);
}
