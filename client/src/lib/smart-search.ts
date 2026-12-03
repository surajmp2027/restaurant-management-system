const SYNONYM_GROUPS: string[][] = [
  ['chai', 'tea', 'masala chai', 'green tea', 'iced tea'],
  ['coffee', 'latte', 'cappuccino', 'espresso', 'americano', 'mocha', 'cold coffee'],
  ['coke', 'cola', 'soda', 'soft drink', 'cold drink', 'beverage', 'drinks', 'juice', 'lassi', 'lemonade', 'mojito', 'shake'],
  ['sweet', 'dessert', 'desserts', 'cake', 'brownie', 'ice cream', 'gelato', 'gulab jamun', 'halwa', 'pastry'],
  ['starter', 'starters', 'appetizer', 'snack', 'snacks', 'small plates', 'bite', 'bites'],
  ['roti', 'naan', 'paratha', 'kulcha', 'bread', 'flatbread', 'chapati'],
  ['rice', 'biryani', 'pulao', 'fried rice', 'jeera rice'],
  ['paneer', 'cottage cheese'],
  ['mutton', 'lamb', 'gosht'],
  ['chicken', 'murgh', 'poultry'],
  ['veg', 'vegetarian', 'plant', 'vegan'],
  ['spicy', 'hot', 'chilli', 'chili', 'masala', 'schezwan', 'pepper'],
  ['combo', 'meal', 'thali', 'platter'],
  ['pizza', 'margherita', 'pepperoni', 'flatbread'],
  ['pasta', 'spaghetti', 'penne', 'alfredo', 'arrabbiata'],
  ['dosa', 'masala dosa', 'idli', 'vada', 'uttapam', 'south indian'],
];

function editDistance(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (Math.abs(m - n) > 3) return 99;
  const dp: number[][] = Array.from({ length: m + 1 }, () => Array(n + 1).fill(0));
  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        dp[i][j] = Math.min(dp[i][j], dp[i - 2][j - 2] + 1);
      }
    }
  }
  return dp[m][n];
}

function expandSynonyms(token: string): string[] {
  const out = new Set<string>([token]);
  for (const group of SYNONYM_GROUPS) {
    if (group.some((term) => term === token || term.includes(token) || (token.length >= 4 && editDistance(token, term) <= 1))) {
      for (const term of group) out.add(term);
    }
  }
  return [...out];
}

export type SearchableDish = {
  name: string;
  description?: string;
  category?: string;
  dietary?: string[];
  isCombo?: boolean;
};

/**
 * Searches menu items with exact matching, synonym expansion, and typo tolerance.
 * When no exact match exists, returns ranked available suggestions ("Are you looking for this?").
 */
export function smartSearchMenu<T extends SearchableDish>(
  items: T[],
  rawQuery: string,
): { exactMatches: T[]; suggestions: T[] } {
  const q = rawQuery.trim().toLowerCase();
  if (!q) return { exactMatches: items, suggestions: [] };

  const tokens = q.split(/\s+/).filter(Boolean);
  const exactMatches: T[] = [];
  const scoredSuggestions: Array<{ item: T; score: number }> = [];

  for (const item of items) {
    const nameLower = item.name.toLowerCase();
    const catLower = (item.category || '').toLowerCase();
    const descLower = (item.description || '').toLowerCase();
    const dietLower = (item.dietary || []).join(' ').toLowerCase();
    const hay = `${nameLower} ${catLower} ${descLower} ${dietLower} ${item.isCombo ? 'combo meal' : ''}`;

    if (hay.includes(q) || tokens.every((tok) => hay.includes(tok))) {
      exactMatches.push(item);
      continue;
    }

    let score = 0;
    const hayWords = hay.split(/[^a-z0-9]+/).filter((w) => w.length >= 2);
    for (const tok of tokens) {
      const expanded = expandSynonyms(tok);
      for (const syn of expanded) {
        if (nameLower.includes(syn)) score += syn === tok ? 8 : 5;
        else if (catLower.includes(syn) || dietLower.includes(syn)) score += 4;
        else if (descLower.includes(syn)) score += 2;
      }
      const maxDist = tok.length <= 4 ? 1 : 2;
      for (const word of hayWords) {
        const dist = editDistance(tok, word);
        if (dist <= maxDist) {
          score += nameLower.includes(word) ? 6 - dist : 3 - dist;
          break;
        }
      }
    }

    if (score > 0) {
      scoredSuggestions.push({ item, score });
    }
  }

  if (exactMatches.length > 0) {
    return { exactMatches, suggestions: [] };
  }

  scoredSuggestions.sort((a, b) => b.score - a.score);
  const suggestions =
    scoredSuggestions.length > 0
      ? scoredSuggestions.slice(0, 4).map((s) => s.item)
      : items.slice(0, 4);

  return { exactMatches: [], suggestions };
}
