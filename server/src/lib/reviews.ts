import { prisma } from './prisma.js';

/** Returns the set of Review IDs that an admin has explicitly hidden (`approved: false`). */
export async function getHiddenReviewIds(restaurantId: string): Promise<Set<string>> {
  const hidden = new Set<string>();
  try {
    const raw = (await prisma.$runCommandRaw({
      find: 'Review',
      filter: { restaurantId: { $oid: restaurantId }, approved: false },
      projection: { _id: 1 },
    })) as { cursor?: { firstBatch?: Array<{ _id?: { $oid?: string } }> } };
    for (const doc of raw?.cursor?.firstBatch || []) {
      if (doc._id?.$oid) hidden.add(doc._id.$oid);
    }
  } catch {
    // ignore
  }
  return hidden;
}

/** Updates the moderation flag (`approved`) on a Review document in MongoDB. */
export async function setReviewApproval(reviewId: string, approved: boolean): Promise<void> {
  await prisma.$runCommandRaw({
    update: 'Review',
    updates: [{ q: { _id: { $oid: reviewId } }, u: { $set: { approved } } }],
  });
}
