import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Router } from 'express';
import bcrypt from 'bcryptjs';
import multer from 'multer';
import { fileTypeFromBuffer } from 'file-type';
import mongoose from 'mongoose';
import webpush from 'web-push';

const { Schema, model } = mongoose;
const pushSchema = new Schema({
  restaurantId: { type: Schema.Types.ObjectId, ref: 'Restaurant', required: true, index: true },
  staffId: { type: Schema.Types.ObjectId, ref: 'Staff' },
  tableId: { type: Schema.Types.ObjectId, ref: 'Table' },
  endpoint: { type: String, required: true, unique: true },
  keys: { p256dh: { type: String, required: true }, auth: { type: String, required: true } },
}, { timestamps: true });
const PushSubscription = model('PushSubscription', pushSchema);

const router = Router();
const asyncRoute = (handler) => (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024, files: 1 } });
const uploadRoot = fileURLToPath(new URL('../../uploads/', import.meta.url));
const allowedRoles = ['hotel-superadmin', 'hotel-admin', 'admin', 'manager', 'staff', 'kitchen'];

router.get('/auth/staff', asyncRoute(async (req, res) => {
  const Staff = mongoose.model('Staff');
  const staff = await Staff.find({ restaurantId: req.auth.restaurantId }).select('name email role active lastLoginAt createdAt').sort({ role: 1, name: 1 }).lean();
  return res.json({ staff });
}));

router.post('/auth/staff', asyncRoute(async (req, res) => {
  const { name, email, password, role = 'staff' } = req.body;
  if (!name || !email || !password || password.length < 10 || !allowedRoles.includes(role)) return res.status(400).json({ error: 'Name, email, valid role and a password of at least 10 characters are required.' });
  if (!canManageRole(req.auth.role, role)) return res.status(403).json({ error: 'Your role cannot create that account type.' });
  const Staff = mongoose.model('Staff');
  const staff = await Staff.create({ restaurantId: req.auth.restaurantId, name, email, role, passwordHash: await bcrypt.hash(password, 12) });
  return res.status(201).json({ staff: publicStaff(staff) });
}));

router.patch('/auth/staff/:id', asyncRoute(async (req, res) => {
  const Staff = mongoose.model('Staff');
  const staff = await Staff.findOne({ _id: req.params.id, restaurantId: req.auth.restaurantId });
  if (!staff) return res.status(404).json({ error: 'Staff account not found in this hotel.' });
  if (staff.id === req.auth.id) return res.status(400).json({ error: 'Use profile settings to change your own account.' });
  if (!canManageRole(req.auth.role, staff.role) || (req.body.role && !canManageRole(req.auth.role, req.body.role))) return res.status(403).json({ error: 'Your role cannot modify this account.' });
  if (req.body.name !== undefined) staff.name = String(req.body.name).trim().slice(0, 100);
  if (req.body.role !== undefined) staff.role = req.body.role;
  if (req.body.active !== undefined) staff.active = Boolean(req.body.active);
  staff.tokenVersion += 1;
  await staff.save();
  return res.json({ staff: publicStaff(staff) });
}));

router.post('/auth/staff/:id/reset-password', asyncRoute(async (req, res) => {
  const password = String(req.body.password || '');
  if (password.length < 10) return res.status(400).json({ error: 'New password must be at least 10 characters.' });
  const Staff = mongoose.model('Staff');
  const staff = await Staff.findOne({ _id: req.params.id, restaurantId: req.auth.restaurantId });
  if (!staff) return res.status(404).json({ error: 'Staff account not found in this hotel.' });
  if (!canManageRole(req.auth.role, staff.role)) return res.status(403).json({ error: 'Your role cannot reset this account.' });
  staff.passwordHash = await bcrypt.hash(password, 12);
  staff.tokenVersion += 1;
  await staff.save();
  return res.json({ ok: true, message: 'Password reset. Existing sessions have been revoked.' });
}));

router.get('/auth/profile', asyncRoute(async (req, res) => {
  const Staff = mongoose.model('Staff');
  const staff = await Staff.findOne({ _id: req.auth.id, restaurantId: req.auth.restaurantId }).select('name email role avatarUrl preferredLanguage createdAt').lean();
  return res.json({ staff });
}));

router.patch('/auth/profile', asyncRoute(async (req, res) => {
  const Staff = mongoose.model('Staff');
  const update = {};
  if (req.body.name !== undefined) update.name = String(req.body.name).trim().slice(0, 100);
  if (req.body.preferredLanguage !== undefined) {
    if (!['en', 'hi', 'kn'].includes(req.body.preferredLanguage)) return res.status(400).json({ error: 'Language must be en, hi, or kn.' });
    update.preferredLanguage = req.body.preferredLanguage;
  }
  const staff = await Staff.findOneAndUpdate({ _id: req.auth.id, restaurantId: req.auth.restaurantId }, { $set: update }, { new: true }).select('name email role avatarUrl preferredLanguage');
  if (!staff) return res.status(404).json({ error: 'Profile not found.' });
  return res.json({ staff });
}));

router.get('/orders/calls', asyncRoute(async (req, res) => {
  const Table = mongoose.model('Table');
  const tables = await Table.find({ restaurantId: req.auth.restaurantId, status: 'needs-help' }).select('label floor seats callAt').sort({ callAt: 1 }).lean();
  return res.json({ calls: tables.map((table) => ({ ...table, id: table._id })) });
}));

router.patch('/orders/calls/:id', asyncRoute(async (req, res) => {
  if (!['acknowledged', 'resolved'].includes(req.body.status)) return res.status(400).json({ error: 'Call status must be acknowledged or resolved.' });
  const Table = mongoose.model('Table');
  const status = req.body.status === 'resolved' ? 'seated' : 'needs-help';
  const table = await Table.findOneAndUpdate({ _id: req.params.id, restaurantId: req.auth.restaurantId, status: 'needs-help' }, { status }, { new: true }).select('label status callAt');
  if (!table) return res.status(404).json({ error: 'Open table request not found.' });
  req.app.get('io').to(`restaurant:${req.auth.restaurantId}`).emit('table:call-updated', { tableId: table.id, label: table.label, status: req.body.status });
  return res.json({ table });
}));

router.post('/menu/:id/image', asyncRoute(async (req, res, next) => {
  if (!['hotel-superadmin', 'hotel-admin', 'admin', 'manager'].includes(req.auth.role)) return res.status(403).json({ error: 'Manager access required.' });
  upload.single('image')(req, res, (error) => {
    if (error) return next(error);
    return saveMenuImage(req, res, next);
  });
}));

async function saveMenuImage(req, res, next) {
  try {
    if (!req.file) return res.status(400).json({ error: 'Choose an image file.' });
    const detected = await fileTypeFromBuffer(req.file.buffer);
    if (!detected || !['image/jpeg', 'image/png', 'image/webp'].includes(detected.mime)) return res.status(415).json({ error: 'Only JPEG, PNG and WebP images are allowed.' });
    const MenuItem = mongoose.model('MenuItem');
    const item = await MenuItem.findOne({ _id: req.params.id, restaurantId: req.auth.restaurantId });
    if (!item) return res.status(404).json({ error: 'Menu item not found in this hotel.' });
    const folder = path.join(uploadRoot, String(req.auth.restaurantId));
    await mkdir(folder, { recursive: true });
    const filename = `${randomUUID()}.${detected.ext}`;
    await writeFile(path.join(folder, filename), req.file.buffer, { flag: 'wx' });
    item.imageUrl = `/uploads/${req.auth.restaurantId}/${filename}`;
    await item.save();
    return res.json({ imageUrl: item.imageUrl });
  } catch (error) {
    return next(error);
  }
}

router.post('/auth/push-subscriptions', asyncRoute(async (req, res) => {
  const subscription = req.body.subscription;
  if (!subscription?.endpoint || !subscription?.keys?.p256dh || !subscription?.keys?.auth) return res.status(400).json({ error: 'A valid browser push subscription is required.' });
  await storePushSubscription(req.auth.restaurantId, subscription, { staffId: req.auth.id });
  return res.status(201).json({ ok: true });
}));

router.delete('/auth/push-subscriptions', asyncRoute(async (req, res) => {
  const endpoint = String(req.body.endpoint || '');
  await PushSubscription.deleteOne({ restaurantId: req.auth.restaurantId, staffId: req.auth.id, endpoint });
  return res.json({ ok: true });
}));

router.get('/reports/daily', requireHotelManagement, asyncRoute(async (req, res) => {
  const day = parseDate(req.query.date) || new Date();
  const from = new Date(day); from.setHours(0, 0, 0, 0);
  const to = new Date(from); to.setDate(to.getDate() + 1);
  return res.json(await reportForRange(req.auth.restaurantId, from, to));
}));

router.get('/reports/range', requireHotelManagement, asyncRoute(async (req, res) => {
  const from = parseDate(req.query.from);
  const through = parseDate(req.query.to);
  if (!from || !through || through < from) return res.status(400).json({ error: 'Provide a valid inclusive from/to date range.' });
  const fromStart = new Date(from); fromStart.setHours(0, 0, 0, 0);
  const toExclusive = new Date(through); toExclusive.setHours(0, 0, 0, 0); toExclusive.setDate(toExclusive.getDate() + 1);
  if ((toExclusive - fromStart) / 86400000 > 366) return res.status(400).json({ error: 'Date range cannot exceed 366 days.' });
  return res.json(await reportForRange(req.auth.restaurantId, fromStart, toExclusive));
}));

function canManageRole(actorRole, targetRole) {
  if (['hotel-superadmin', 'admin'].includes(actorRole)) return ['hotel-admin', 'manager', 'staff', 'kitchen'].includes(targetRole);
  if (['hotel-admin'].includes(actorRole)) return ['manager', 'staff', 'kitchen'].includes(targetRole);
  if (actorRole === 'manager') return ['staff', 'kitchen'].includes(targetRole);
  return false;
}

function requireHotelManagement(req, res, next) {
  return ['hotel-superadmin', 'hotel-admin', 'admin', 'manager'].includes(req.auth.role)
    ? next()
    : res.status(403).json({ error: 'Manager access is required for financial reports.' });
}

function publicStaff(staff) {
  return { id: staff.id, name: staff.name, email: staff.email, role: staff.role, active: staff.active, lastLoginAt: staff.lastLoginAt, createdAt: staff.createdAt };
}

function parseDate(value) {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(String(value))) return null;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

async function reportForRange(restaurantId, from, to) {
  const Order = mongoose.model('Order');
  const match = { restaurantId: new mongoose.Types.ObjectId(restaurantId), createdAt: { $gte: from, $lt: to }, status: { $ne: 'cancelled' } };
  const [summary, popularItems, settlements] = await Promise.all([
    Order.aggregate([{ $match: match }, { $group: { _id: null, orders: { $sum: 1 }, gross: { $sum: '$total' }, tips: { $sum: '$tip' }, settled: { $sum: { $cond: [{ $eq: ['$paymentStatus', 'paid'] }, '$total', 0] } }, unpaid: { $sum: { $cond: [{ $ne: ['$paymentStatus', 'paid'] }, '$total', 0] } } } }]),
    Order.aggregate([{ $match: match }, { $unwind: '$items' }, { $group: { _id: '$items.name', quantity: { $sum: '$items.quantity' }, sales: { $sum: { $multiply: ['$items.quantity', '$items.unitPrice'] } } } }, { $sort: { quantity: -1 } }, { $limit: 20 }]),
    Order.aggregate([{ $match: { ...match, paymentStatus: 'paid' } }, { $group: { _id: { $dateToString: { format: '%Y-%m-%d', date: '$updatedAt' } }, amount: { $sum: '$total' }, count: { $sum: 1 } } }, { $sort: { _id: 1 } }]),
  ]);
  return { from, to, summary: summary[0] || { orders: 0, gross: 0, tips: 0, settled: 0, unpaid: 0 }, popularItems, settlements };
}

export async function storePushSubscription(restaurantId, subscription, owner = {}) {
  return PushSubscription.findOneAndUpdate({ endpoint: subscription.endpoint }, {
    restaurantId, staffId: owner.staffId || null, tableId: owner.tableId || null, endpoint: subscription.endpoint, keys: subscription.keys,
  }, { upsert: true, new: true, setDefaultsOnInsert: true });
}

export async function sendPushToRestaurant(restaurantId, payload, tableId = null) {
  if (!process.env.VAPID_PUBLIC_KEY || !process.env.VAPID_PRIVATE_KEY) return;
  webpush.setVapidDetails(process.env.VAPID_SUBJECT || 'mailto:admin@example.com', process.env.VAPID_PUBLIC_KEY, process.env.VAPID_PRIVATE_KEY);
  const targets = [{ staffId: { $ne: null } }];
  if (tableId) targets.push({ tableId });
  const subscriptions = await PushSubscription.find({ restaurantId, $or: targets }).lean();
  await Promise.allSettled(subscriptions.map((subscription) => webpush.sendNotification(subscription, JSON.stringify(payload))));
}

export default router;