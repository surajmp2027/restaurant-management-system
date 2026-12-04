import type { Server as SocketServer } from 'socket.io';
import { prisma } from './prisma.js';
import { publicSiteRoom, restaurantRoom } from '../realtime/socket.js';

export type CourseKey = 'starters' | 'mains' | 'desserts' | 'drinks';

export function inferCourseFromCategory(category: string): CourseKey {
  const c = String(category || '').toLowerCase();
  if (/(starter|small|appetizer|snack|chaat|soup|salad)/.test(c)) return 'starters';
  if (/(dessert|sweet|ice|cake|gulab|kulfi)/.test(c)) return 'desserts';
  if (/(drink|beverage|chai|coffee|juice|shake|mocktail|bar)/.test(c)) return 'drinks';
  return 'mains';
}

/**
 * Checks all menu items with recipes in the restaurant:
 * If any required recipe ingredient has stock < recipe.quantity, marks the dish unavailable (Auto-86)
 * and broadcasts `menu:availability` over Socket.IO.
 */
export async function syncMenuAvailabilityFromStock(
  restaurantId: string,
  io?: SocketServer,
): Promise<string[]> {
  const [ingredients, menuItems] = await Promise.all([
    prisma.ingredient.findMany({
      where: { restaurantId },
      select: { id: true, stock: true },
    }),
    prisma.menuItem.findMany({
      where: { restaurantId },
      select: { id: true, name: true, isAvailable: true, recipe: true },
    }),
  ]);

  const stockMap = new Map(ingredients.map((i) => [i.id, i.stock]));
  const disabledNames: string[] = [];

  for (const item of menuItems) {
    if (!item.recipe || item.recipe.length === 0) continue;
    const outOfStock = item.recipe.some((r) => {
      const available = stockMap.get(r.ingredientId);
      return available !== undefined && available < r.quantity;
    });
    if (outOfStock && item.isAvailable) {
      await prisma.menuItem.update({
        where: { id: item.id },
        data: { isAvailable: false },
      });
      disabledNames.push(item.name);
      if (io) {
        io.to(restaurantRoom(restaurantId)).emit('menu:availability', {
          itemId: item.id,
          name: item.name,
          isAvailable: false,
          reason: 'auto-86',
        });
        io.to(publicSiteRoom(restaurantId)).emit('menu:availability', {
          itemId: item.id,
          name: item.name,
          isAvailable: false,
          reason: 'auto-86',
        });
      }
    }
  }
  return disabledNames;
}
