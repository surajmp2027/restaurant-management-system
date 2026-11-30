/** Formats elapsed minutes into min -> hr -> d -> wk -> mo -> yr. */
export function formatElapsedMinutes(totalMinutes: number): string {
  const m = Math.max(0, Math.floor(Number(totalMinutes) || 0));
  if (m < 60) return `${m} min`;
  const hours = Math.floor(m / 60);
  if (hours < 24) return `${hours} hr`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days} d`;
  if (days < 30) return `${Math.floor(days / 7)} wk`;
  if (days < 365) return `${Math.floor(days / 30)} mo`;
  return `${Math.floor(days / 365)} yr`;
}
