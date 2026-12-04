export interface LedgerOrderItem {
  itemId: string;
  quantity: number;
}

export interface LedgerRecipeIngredient {
  ingredientId: string;
  quantity: number;
}

export interface OrderMarginSummary {
  revenueExTax: number;
  recipeCost: number;
  grossProfit: number;
  marginPct: number;
}

export function roundMoney(value: number): number {
  return Math.round(value * 100) / 100;
}

/**
 * Compute internal order COGS and gross profit margin from recipe ingredients.
 * Never exposed on guest receipts — restricted to admin/manager ledger views.
 */
export function computeOrderMargin(
  subtotal: number,
  items: LedgerOrderItem[],
  menuRecipeMap: Map<string, LedgerRecipeIngredient[]>,
  ingredientCostMap: Map<string, number>,
): OrderMarginSummary {
  let recipeCost = 0;
  for (const item of items) {
    const recipe = menuRecipeMap.get(item.itemId);
    if (!recipe || !recipe.length) continue;
    const qty = Math.max(0, Number(item.quantity) || 0);
    for (const ing of recipe) {
      const unitCost = Math.max(0, ingredientCostMap.get(ing.ingredientId) ?? 0);
      recipeCost += (Number(ing.quantity) || 0) * unitCost * qty;
    }
  }
  const revenueExTax = roundMoney(Math.max(0, subtotal));
  const roundedCost = roundMoney(recipeCost);
  const grossProfit = roundMoney(revenueExTax - roundedCost);
  const marginPct = revenueExTax > 0 ? roundMoney((grossProfit / revenueExTax) * 100) : 0;
  return {
    revenueExTax,
    recipeCost: roundedCost,
    grossProfit,
    marginPct,
  };
}

export interface BlindCountVarianceRow {
  ingredientId: string;
  name: string;
  unit: string;
  expectedStock: number;
  physicalStock: number;
  varianceQty: number;
  varianceValue: number;
  variancePct: number;
}

export function computeBlindCountVariance(
  items: Array<{
    ingredientId: string;
    name: string;
    unit: string;
    expectedStock: number;
    physicalStock: number;
    costPerUnit: number;
  }>,
): {
  rows: BlindCountVarianceRow[];
  totalVarianceValue: number;
} {
  let totalVarianceValue = 0;
  const rows = items.map((item) => {
    const expected = Math.max(0, Number(item.expectedStock) || 0);
    const physical = Math.max(0, Number(item.physicalStock) || 0);
    const cost = Math.max(0, Number(item.costPerUnit) || 0);
    const varianceQty = roundMoney(physical - expected);
    const varianceValue = roundMoney(varianceQty * cost);
    const variancePct = expected > 0 ? roundMoney((varianceQty / expected) * 100) : physical > 0 ? 100 : 0;
    totalVarianceValue += varianceValue;
    return {
      ingredientId: item.ingredientId,
      name: item.name,
      unit: item.unit,
      expectedStock: expected,
      physicalStock: physical,
      varianceQty,
      varianceValue,
      variancePct,
    };
  });
  return { rows, totalVarianceValue: roundMoney(totalVarianceValue) };
}

export function estimateDaysLeft(currentStock: number, sevenDayUsedQty: number): number | null {
  if (currentStock <= 0) return 0;
  if (!Number.isFinite(sevenDayUsedQty) || sevenDayUsedQty <= 0) return null;
  const dailyAvg = sevenDayUsedQty / 7;
  return Math.round((currentStock / dailyAvg) * 10) / 10;
}

export function computePriceSpikePct(currentCost: number, prevCost: number): number {
  if (!Number.isFinite(prevCost) || prevCost <= 0 || currentCost <= prevCost) return 0;
  return Math.round(((currentCost - prevCost) / prevCost) * 100);
}

export function convertPurchaseQuantity(
  quantity: number,
  fromUnit: 'g' | 'kg' | 'ml' | 'l' | 'pcs',
  toUnit: 'g' | 'kg' | 'ml' | 'l' | 'pcs',
  packSize = 1,
): number {
  const q = Math.max(0, Number(quantity) || 0) * Math.max(1, Number(packSize) || 1);
  if (fromUnit === toUnit) return roundMoney(q);
  if (fromUnit === 'kg' && toUnit === 'g') return roundMoney(q * 1000);
  if (fromUnit === 'g' && toUnit === 'kg') return roundMoney(q / 1000);
  if (fromUnit === 'l' && toUnit === 'ml') return roundMoney(q * 1000);
  if (fromUnit === 'ml' && toUnit === 'l') return roundMoney(q / 1000);
  return roundMoney(q);
}
