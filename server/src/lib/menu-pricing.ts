/** Checks whether current HH:MM time is inside an optional [from, to] window (supports overnight windows). */
export function isWithinTimeWindow(from: string, to: string, now = new Date()): boolean {
  if (!from || !to) return true;
  const parseMinutes = (hhmm: string) => {
    const [h, m] = hhmm.split(':').map(Number);
    return Number.isFinite(h) && Number.isFinite(m) ? h * 60 + m : null;
  };
  const start = parseMinutes(from);
  const end = parseMinutes(to);
  if (start === null || end === null) return true;
  const current = now.getHours() * 60 + now.getMinutes();
  return start <= end ? current >= start && current <= end : current >= start || current <= end;
}

/** Computes the active menu price, applying happyHourPrice when within the configured window. */
export function effectiveMenuPrice(
  item: { price: number; happyHourPrice?: number | null; availableFrom?: string; availableTo?: string },
  now = new Date(),
): { effectivePrice: number; isHappyHour: boolean } {
  if (
    item.happyHourPrice !== null &&
    item.happyHourPrice !== undefined &&
    item.happyHourPrice >= 0 &&
    item.availableFrom &&
    item.availableTo &&
    isWithinTimeWindow(item.availableFrom, item.availableTo, now)
  ) {
    return { effectivePrice: item.happyHourPrice, isHappyHour: true };
  }
  return { effectivePrice: item.price, isHappyHour: false };
}
