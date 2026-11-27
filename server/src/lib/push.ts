import webpush from 'web-push';
import { prisma } from './prisma.js';

interface PushSubscriptionPayload {
  endpoint: string;
  keys: { p256dh: string; auth: string };
}

export async function storePushSubscription(
  restaurantId: string,
  subscription: PushSubscriptionPayload,
  owner: { staffId?: string | null; tableId?: string | null } = {},
) {
  return prisma.pushSubscription.upsert({
    where: { endpoint: subscription.endpoint },
    create: {
      restaurantId,
      staffId: owner.staffId || null,
      tableId: owner.tableId || null,
      endpoint: subscription.endpoint,
      keys: subscription.keys,
    },
    update: {
      restaurantId,
      staffId: owner.staffId || null,
      tableId: owner.tableId || null,
      keys: subscription.keys,
    },
  });
}

export async function sendPushToRestaurant(
  restaurantId: string,
  payload: Record<string, unknown>,
  tableId: string | null = null,
) {
  if (!process.env.VAPID_PUBLIC_KEY || !process.env.VAPID_PRIVATE_KEY) return;
  webpush.setVapidDetails(
    process.env.VAPID_SUBJECT || 'mailto:admin@example.com',
    process.env.VAPID_PUBLIC_KEY,
    process.env.VAPID_PRIVATE_KEY,
  );
  const targets: Array<{ staffId?: { not: null }; tableId?: string }> = [{ staffId: { not: null } }];
  if (tableId) targets.push({ tableId });
  const subscriptions = await prisma.pushSubscription.findMany({
    where: { restaurantId, OR: targets },
  });
  await Promise.allSettled(
    subscriptions.map((subscription) =>
      webpush.sendNotification(
        { endpoint: subscription.endpoint, keys: subscription.keys },
        JSON.stringify(payload),
      ),
    ),
  );
}
