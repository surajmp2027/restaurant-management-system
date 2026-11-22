import 'dotenv/config';
import { randomBytes, randomUUID } from 'node:crypto';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import bcrypt from 'bcryptjs';
import cors from 'cors';
import express from 'express';
import rateLimit from 'express-rate-limit';
import helmet from 'helmet';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import { Server as SocketServer } from 'socket.io';
import hotelAdminRouter, { sendPushToRestaurant, storePushSubscription } from './routes/hotel-admin.js';
import guestGameRouter from './routes/guest-games.js';
import platformRouter from './routes/platform.js';

const app = express();
const server = http.createServer(app);
const io = new SocketServer(server, {
  cors: { origin: process.env.CLIENT_ORIGIN || 'http://localhost:5173', methods: ['GET', 'POST', 'PATCH'] },
});
app.set('io', io);

app.use(helmet());
app.use(cors({ origin: process.env.CLIENT_ORIGIN || 'http://localhost:5173', credentials: true }));
app.use(express.json({ limit: '32kb' }));
const authLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 12, standardHeaders: 'draft-8', legacyHeaders: false });
const publicLimiter = rateLimit({ windowMs: 60 * 1000, limit: 60, standardHeaders: 'draft-8', legacyHeaders: false });
app.use('/api/auth/login', authLimiter);
app.use('/api/platform/auth/login', authLimiter);
app.use('/api/public', publicLimiter);

const { Schema, model, Types } = mongoose;
const tenantField = { type: Schema.Types.ObjectId, ref: 'Restaurant', required: true, index: true };

const restaurantSchema = new Schema({
  name: { type: String, required: true, trim: true, maxlength: 120 },
  slug: { type: String, required: true, unique: true, lowercase: true, trim: true },
  status: { type: String, enum: ['trial', 'active', 'suspended'], default: 'trial', index: true },
  contactName: { type: String, default: '', maxlength: 100 },
  contactEmail: { type: String, default: '', lowercase: true, maxlength: 160 },
  phone: { type: String, default: '', maxlength: 40 },
  city: { type: String, default: '', maxlength: 80 },
  country: { type: String, default: '', maxlength: 80 },
  plan: { type: String, default: 'Starter', maxlength: 40 },
  monthlyAmount: { type: Number, default: 0, min: 0 },
  settings: {
    taxRate: { type: Number, default: 0.05, min: 0, max: 1 },
    serviceCharge: { type: Number, default: 0, min: 0, max: 1 },
    wifiSsid: { type: String, default: '' },
    wifiPassword: { type: String, default: '' },
    currency: { type: String, default: 'INR' },
  },
}, { timestamps: true });

const staffSchema = new Schema({
  restaurantId: tenantField,
  name: { type: String, required: true, trim: true, maxlength: 100 },
  email: { type: String, required: true, lowercase: true, trim: true },
  passwordHash: { type: String, required: true, select: false },
  role: { type: String, enum: ['hotel-superadmin', 'hotel-admin', 'admin', 'manager', 'staff', 'kitchen'], default: 'staff' },
  active: { type: Boolean, default: true },
  tokenVersion: { type: Number, default: 0 },
  avatarUrl: { type: String, default: '' },
  preferredLanguage: { type: String, enum: ['en', 'hi', 'kn'], default: 'en' },
  lastLoginAt: Date,
}, { timestamps: true });
staffSchema.index({ restaurantId: 1, email: 1 }, { unique: true });

const tableSchema = new Schema({
  restaurantId: tenantField,
  publicCode: { type: String, required: true, unique: true, default: () => randomBytes(18).toString('base64url') },
  label: { type: String, required: true, trim: true },
  seats: { type: Number, required: true, min: 1, max: 50 },
  floor: { type: String, default: 'Main dining room' },
  positionX: { type: Number, default: 10, min: 0, max: 100 },
  positionY: { type: Number, default: 10, min: 0, max: 100 },
  status: { type: String, enum: ['available', 'seated', 'needs-help'], default: 'available' },
  callAt: Date,
}, { timestamps: true });
tableSchema.index({ restaurantId: 1, label: 1 }, { unique: true });

const menuItemSchema = new Schema({
  restaurantId: tenantField,
  name: { type: String, required: true, trim: true, maxlength: 120 },
  description: { type: String, default: '', maxlength: 500 },
  category: { type: String, required: true, trim: true },
  price: { type: Number, required: true, min: 0 },
  dietary: [{ type: String, enum: ['vegetarian', 'vegan', 'gluten-free', 'dairy-free'] }],
  allergens: [{ type: String, maxlength: 60 }],
  spiceLevel: { type: String, enum: ['none', 'mild', 'medium', 'hot'], default: 'none' },
  portion: { type: String, default: '' },
  options: [{ name: String, choices: [{ name: String, priceDelta: Number }] }],
  isAvailable: { type: Boolean, default: true },
  station: { type: String, default: 'hot-line' },
  imageUrl: { type: String, default: '' },
}, { timestamps: true });
menuItemSchema.index({ restaurantId: 1, category: 1, isAvailable: 1 });

const orderSchema = new Schema({
  restaurantId: tenantField,
  tableId: { type: Schema.Types.ObjectId, ref: 'Table', required: true },
  orderNumber: { type: String, required: true },
  guestName: { type: String, default: 'Table guest', maxlength: 80 },
  items: [{
    itemId: { type: Schema.Types.ObjectId, ref: 'MenuItem', required: true },
    name: { type: String, required: true },
    quantity: { type: Number, required: true, min: 1, max: 30 },
    unitPrice: { type: Number, required: true, min: 0 },
    options: [{ name: String, priceDelta: Number }],
    notes: { type: String, default: '', maxlength: 240 },
  }],
  subtotal: { type: Number, required: true, min: 0 },
  tax: { type: Number, required: true, min: 0 },
  tip: { type: Number, default: 0, min: 0 },
  total: { type: Number, required: true, min: 0 },
  status: { type: String, enum: ['received', 'preparing', 'ready', 'served', 'cancelled'], default: 'received' },
  paymentStatus: { type: String, enum: ['unpaid', 'cash-pending', 'paid'], default: 'unpaid' },
  paymentMethod: { type: String, default: '' },
  paidAt: Date,
  station: { type: String, default: 'hot-line' },
}, { timestamps: true });
orderSchema.index({ restaurantId: 1, status: 1, createdAt: -1 });
orderSchema.index({ restaurantId: 1, tableId: 1, paymentStatus: 1 });

const reviewSchema = new Schema({
  restaurantId: tenantField,
  tableId: { type: Schema.Types.ObjectId, ref: 'Table', required: true },
  rating: { type: Number, required: true, min: 1, max: 5 },
  comment: { type: String, default: '', maxlength: 500 },
}, { timestamps: true });
reviewSchema.index({ restaurantId: 1, createdAt: -1 });

const Restaurant = model('Restaurant', restaurantSchema);
const Staff = model('Staff', staffSchema);
const Table = model('Table', tableSchema);
const MenuItem = model('MenuItem', menuItemSchema);
const Order = model('Order', orderSchema);
const Review = model('Review', reviewSchema);

const asyncRoute = (handler) => (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);
const publicTable = (code) => Table.findOne({ publicCode: code }).lean();
const restaurantRoom = (restaurantId) => `restaurant:${restaurantId}`;

app.get('/api/health', (_req, res) => res.json({ ok: true, database: mongoose.connection.readyState === 1 ? 'connected' : 'disconnected' }));
app.use('/api', (_req, res, next) => {
  if (mongoose.connection.readyState !== 1) return res.status(503).json({ error: 'Restaurant database is not connected. Configure MONGODB_URI and restart the API.' });
  return next();
});
app.use('/uploads', express.static(fileURLToPath(new URL('../uploads/', import.meta.url)), { maxAge: '1d', immutable: true }));

app.use('/api/platform', platformRouter);
app.use('/api/public', guestGameRouter);

app.post('/api/auth/login', asyncRoute(async (req, res) => {
  const { workspaceSlug, email, password } = req.body;
  if (!workspaceSlug || !email || !password) return res.status(400).json({ error: 'Workspace, email and password are required.' });
  const restaurant = await Restaurant.findOne({ slug: String(workspaceSlug).toLowerCase().trim() }).select('_id name slug status');
  if (!restaurant) return res.status(401).json({ error: 'Workspace or credentials are incorrect.' });
  if (restaurant.status === 'suspended') return res.status(403).json({ error: 'This hotel workspace is suspended. Contact Websone support.' });
  const staff = await Staff.findOne({ restaurantId: restaurant._id, email: String(email).toLowerCase().trim(), active: true }).select('+passwordHash name role restaurantId tokenVersion preferredLanguage');
  if (!staff || !await bcrypt.compare(password, staff.passwordHash)) return res.status(401).json({ error: 'Workspace or credentials are incorrect.' });
  if (req.body.role === 'admin' && !['hotel-superadmin', 'hotel-admin', 'admin', 'manager'].includes(staff.role)) return res.status(403).json({ error: 'This account does not have admin access.' });
  if (req.body.role === 'staff' && !['staff', 'kitchen'].includes(staff.role)) return res.status(403).json({ error: 'Choose the admin sign-in option for this account.' });
  staff.lastLoginAt = new Date();
  await staff.save();
  return res.json({ token: signToken(staff), user: { id: staff.id, name: staff.name, role: staff.role, preferredLanguage: staff.preferredLanguage || 'en' }, restaurant: { id: restaurant.id, name: restaurant.name, slug: restaurant.slug } });
}));

app.get('/api/public/tables/:code', asyncRoute(async (req, res) => {
  const table = await publicTable(req.params.code);
  if (!table) return res.status(404).json({ error: 'This table link is not valid.' });
  const [restaurant, menu] = await Promise.all([
    Restaurant.findById(table.restaurantId).select('name settings.wifiSsid settings.wifiPassword settings.currency').lean(),
    MenuItem.find({ restaurantId: table.restaurantId, isAvailable: true }).select('name description category price dietary allergens spiceLevel portion options station').lean(),
  ]);
  return res.json({ restaurant, table: { id: table._id, label: table.label, seats: table.seats }, menu });
}));

app.post('/api/public/tables/:code/orders', asyncRoute(async (req, res) => {
  const table = await publicTable(req.params.code);
  if (!table) return res.status(404).json({ error: 'This table link is not valid.' });
  const requestedItems = Array.isArray(req.body.items) ? req.body.items : [];
  if (!requestedItems.length || requestedItems.length > 30) return res.status(400).json({ error: 'Add between 1 and 30 menu items.' });
  const ids = [...new Set(requestedItems.map((item) => String(item.itemId)))];
  if (ids.some((id) => !Types.ObjectId.isValid(id))) return res.status(400).json({ error: 'An item in this order is invalid.' });
  const menuItems = await MenuItem.find({ _id: { $in: ids }, restaurantId: table.restaurantId, isAvailable: true }).lean();
  const menuById = new Map(menuItems.map((item) => [String(item._id), item]));
  if (menuById.size !== ids.length) return res.status(400).json({ error: 'One or more items are unavailable.' });
  const items = requestedItems.map((requested) => {
    const menuItem = menuById.get(String(requested.itemId));
    const quantity = Number(requested.quantity);
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 30) throw Object.assign(new Error('Item quantities must be between 1 and 30.'), { status: 400 });
    return { itemId: menuItem._id, name: menuItem.name, quantity, unitPrice: menuItem.price, notes: String(requested.notes || '').slice(0, 240) };
  });
  const subtotal = items.reduce((sum, item) => sum + item.unitPrice * item.quantity, 0);
  const restaurant = await Restaurant.findById(table.restaurantId).select('settings.taxRate').lean();
  const tax = Math.round(subtotal * (restaurant?.settings?.taxRate || 0));
  const tip = Number(req.body.tip || 0);
  if (!Number.isFinite(tip) || tip < 0 || tip > subtotal) return res.status(400).json({ error: 'Tip must be between zero and the order subtotal.' });
  const order = await Order.create({
    restaurantId: table.restaurantId,
    tableId: table._id,
    orderNumber: `W-${randomUUID().slice(0, 8).toUpperCase()}`,
    guestName: String(req.body.guestName || 'Table guest').slice(0, 80),
    items, subtotal, tax, tip, total: subtotal + tax + tip,
    station: items.length === 1 ? menuById.get(String(items[0].itemId)).station : 'multiple',
  });
  io.to(restaurantRoom(table.restaurantId)).emit('order:created', order);
  io.to(tableRoom(table._id)).emit('order:created', { id: order.id, orderNumber: order.orderNumber, status: order.status });
  return res.status(201).json({ order: { id: order.id, orderNumber: order.orderNumber, status: order.status, subtotal, tax, total: order.total } });
}));

app.get('/api/public/tables/:code/orders', asyncRoute(async (req, res) => {
  const table = await publicTable(req.params.code);
  if (!table) return res.status(404).json({ error: 'This table link is not valid.' });
  const orders = await Order.find({ restaurantId: table.restaurantId, tableId: table._id, paymentStatus: { $ne: 'paid' }, status: { $ne: 'cancelled' } }).sort({ createdAt: -1 }).select('orderNumber status subtotal tax tip total createdAt').lean();
  return res.json({ orders: orders.map((order) => ({ id: String(order._id), orderNumber: order.orderNumber, status: order.status, subtotal: order.subtotal, tax: order.tax, tip: order.tip, total: order.total, createdAt: order.createdAt })) });
}));

app.post('/api/public/tables/:code/reviews', asyncRoute(async (req, res) => {
  const table = await publicTable(req.params.code);
  if (!table) return res.status(404).json({ error: 'This table link is not valid.' });
  const rating = Number(req.body.rating);
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) return res.status(400).json({ error: 'Rating must be between 1 and 5.' });
  const review = await Review.create({ restaurantId: table.restaurantId, tableId: table._id, rating, comment: String(req.body.comment || '').slice(0, 500) });
  io.to(restaurantRoom(table.restaurantId)).emit('review:created', { tableId: String(table._id), rating, createdAt: review.createdAt });
  return res.status(201).json({ ok: true });
}));

app.post('/api/public/tables/:code/cash-request', asyncRoute(async (req, res) => {
  const table = await publicTable(req.params.code);
  if (!table) return res.status(404).json({ error: 'This table link is not valid.' });
  const orders = await Order.find({ restaurantId: table.restaurantId, tableId: table._id, paymentStatus: 'unpaid', status: { $ne: 'cancelled' } }).select('_id total');
  if (!orders.length) return res.status(404).json({ error: 'There are no unpaid orders for this table.' });
  await Order.updateMany({ _id: { $in: orders.map((order) => order._id) }, restaurantId: table.restaurantId }, { paymentStatus: 'cash-pending' });
  const call = { tableId: String(table._id), label: table.label, amount: orders.reduce((sum, order) => sum + order.total, 0), status: 'cash-pending' };
  io.to(restaurantRoom(table.restaurantId)).emit('cash:request', call);
  await sendPushToRestaurant(table.restaurantId, { title: 'Cash requested', body: `${table.label} asked staff to collect the bill.`, data: { tableId: String(table._id) } });
  return res.json({ ok: true, request: call });
}));

app.post('/api/public/tables/:code/call-staff', asyncRoute(async (req, res) => {
  const table = await publicTable(req.params.code);
  if (!table) return res.status(404).json({ error: 'This table link is not valid.' });
  const updated = await Table.findOneAndUpdate({ _id: table._id, restaurantId: table.restaurantId }, { status: 'needs-help', callAt: new Date() }, { new: true }).select('label status callAt');
  const call = { tableId: table._id, label: table.label, status: 'needs-help', callAt: updated.callAt };
  io.to(restaurantRoom(table.restaurantId)).emit('table:help', call);
  io.to(tableRoom(table._id)).emit('table:help:received', { status: 'received' });
  return res.json({ ok: true, table: updated });
}));

app.post('/api/public/tables/:code/push-subscriptions', asyncRoute(async (req, res) => {
  const table = await publicTable(req.params.code);
  if (!table) return res.status(404).json({ error: 'This table link is not valid.' });
  const subscription = req.body?.subscription;
  if (!subscription?.endpoint || !subscription?.keys?.p256dh || !subscription?.keys?.auth) return res.status(400).json({ error: 'A valid browser push subscription is required.' });
  await storePushSubscription(table.restaurantId, subscription, { tableId: table._id });
  return res.status(201).json({ ok: true });
}));

app.use('/api', authenticate);
app.use('/api', hotelAdminRouter);
app.get('/api/session', asyncRoute(async (req, res) => {
  const restaurant = await Restaurant.findById(req.auth.restaurantId).select('name slug settings').lean();
  const staff = await Staff.findOne({ _id: req.auth.id, restaurantId: req.auth.restaurantId }).select('preferredLanguage').lean();
  return res.json({ user: { id: req.auth.id, name: req.auth.name, role: req.auth.role, preferredLanguage: staff?.preferredLanguage || 'en' }, restaurant });
}));

app.get('/api/tables', asyncRoute(async (req, res) => {
  const tables = await Table.find({ restaurantId: req.auth.restaurantId }).sort({ label: 1 }).lean();
  return res.json({ tables });
}));

app.post('/api/tables', requireRoles('hotel-superadmin', 'hotel-admin', 'admin', 'manager'), asyncRoute(async (req, res) => {
  const { label, seats, floor } = req.body;
  const existingCount = await Table.countDocuments({ restaurantId: req.auth.restaurantId, floor: floor || 'Main dining room' });
  const table = await Table.create({
    restaurantId: req.auth.restaurantId,
    label,
    seats,
    floor,
    positionX: req.body.positionX ?? 12 + (existingCount % 4) * 22,
    positionY: req.body.positionY ?? 16 + Math.floor(existingCount / 4) * 28,
  });
  return res.status(201).json({ table: { ...table.toObject(), qrPath: `/table/${table.publicCode}` } });
}));

app.patch('/api/tables/:id', requireRoles('hotel-superadmin', 'hotel-admin', 'admin', 'manager'), asyncRoute(async (req, res) => {
  const fields = ['label', 'seats', 'floor', 'positionX', 'positionY', 'status'];
  const changes = Object.fromEntries(fields.filter((field) => Object.hasOwn(req.body, field)).map((field) => [field, req.body[field]]));
  if (!Object.keys(changes).length) return res.status(400).json({ error: 'Provide at least one editable table field.' });
  const table = await Table.findOneAndUpdate({ _id: req.params.id, restaurantId: req.auth.restaurantId }, { $set: changes }, { new: true, runValidators: true });
  if (!table) return res.status(404).json({ error: 'Table not found in this hotel.' });
  io.to(restaurantRoom(req.auth.restaurantId)).emit('table:updated', table);
  return res.json({ table });
}));

app.get('/api/menu', asyncRoute(async (req, res) => {
  const items = await MenuItem.find({ restaurantId: req.auth.restaurantId }).sort({ category: 1, name: 1 }).lean();
  return res.json({ items });
}));

app.post('/api/menu', requireRoles('hotel-superadmin', 'hotel-admin', 'admin', 'manager'), asyncRoute(async (req, res) => {
  const item = await MenuItem.create({ ...req.body, restaurantId: req.auth.restaurantId });
  return res.status(201).json({ item });
}));

app.patch('/api/menu/:id', requireRoles('hotel-superadmin', 'hotel-admin', 'admin', 'manager'), asyncRoute(async (req, res) => {
  const editableFields = ['name', 'description', 'category', 'price', 'dietary', 'allergens', 'spiceLevel', 'portion', 'options', 'isAvailable', 'station'];
  const changes = Object.fromEntries(editableFields.filter((field) => Object.hasOwn(req.body, field)).map((field) => [field, req.body[field]]));
  if (!Object.keys(changes).length) return res.status(400).json({ error: 'Provide at least one editable menu field.' });
  const item = await MenuItem.findOneAndUpdate({ _id: req.params.id, restaurantId: req.auth.restaurantId }, { $set: changes }, { new: true, runValidators: true });
  if (!item) return res.status(404).json({ error: 'Menu item not found.' });
  return res.json({ item });
}));

app.get('/api/orders', asyncRoute(async (req, res) => {
  const orders = await Order.find({ restaurantId: req.auth.restaurantId, status: { $ne: 'cancelled' } }).sort({ createdAt: -1 }).limit(200).populate('tableId', 'label').lean();
  return res.json({ orders });
}));

app.patch('/api/orders/:id/status', requireRoles('hotel-superadmin', 'hotel-admin', 'admin', 'manager', 'staff', 'kitchen'), asyncRoute(async (req, res) => {
  const allowed = ['received', 'preparing', 'ready', 'served', 'cancelled'];
  if (!allowed.includes(req.body.status)) return res.status(400).json({ error: 'Invalid order status.' });
  const order = await Order.findOneAndUpdate({ _id: req.params.id, restaurantId: req.auth.restaurantId }, { status: req.body.status }, { new: true, runValidators: true });
  if (!order) return res.status(404).json({ error: 'Order not found.' });
  io.to(restaurantRoom(req.auth.restaurantId)).emit('order:updated', order);
  io.to(tableRoom(order.tableId)).emit('order:updated', { id: order.id, orderNumber: order.orderNumber, status: order.status });
  if (order.status === 'ready') await sendPushToRestaurant(req.auth.restaurantId, { title: 'Your order is ready', body: `${order.orderNumber} is ready to serve.`, data: { orderId: order.id, tableId: String(order.tableId) } }, order.tableId);
  return res.json({ order });
}));

app.get('/api/billing/open', asyncRoute(async (req, res) => {
  const orders = await Order.find({ restaurantId: req.auth.restaurantId, paymentStatus: { $ne: 'paid' }, status: { $nin: ['cancelled'] } }).sort({ createdAt: 1 }).populate('tableId', 'label').lean();
  return res.json({ orders });
}));

app.get('/api/payments/cash-requests', asyncRoute(async (req, res) => {
  const requests = await Order.find({ restaurantId: req.auth.restaurantId, paymentStatus: 'cash-pending' }).sort({ updatedAt: 1 }).populate('tableId', 'label floor').select('orderNumber total updatedAt tableId').lean();
  return res.json({ requests });
}));

app.post('/api/payments/cash-requests/:id/confirm', requireRoles('hotel-superadmin', 'hotel-admin', 'admin', 'manager', 'staff'), asyncRoute(async (req, res) => {
  const order = await Order.findOneAndUpdate({ _id: req.params.id, restaurantId: req.auth.restaurantId, paymentStatus: 'cash-pending' }, { paymentStatus: 'paid', paymentMethod: 'cash', paidAt: new Date() }, { new: true });
  if (!order) return res.status(404).json({ error: 'Pending cash request not found.' });
  io.to(restaurantRoom(req.auth.restaurantId)).emit('billing:settled', { orderId: order.id, method: 'cash', total: order.total });
  io.to(tableRoom(order.tableId)).emit('order:updated', { id: order.id, orderNumber: order.orderNumber, status: 'paid' });
  return res.json({ order });
}));

app.post('/api/billing/:orderId/cash', requireRoles('hotel-superadmin', 'hotel-admin', 'admin', 'manager', 'staff'), asyncRoute(async (req, res) => {
  const order = await Order.findOneAndUpdate(
    { _id: req.params.orderId, restaurantId: req.auth.restaurantId, paymentStatus: { $ne: 'paid' } },
    { paymentStatus: 'paid', paymentMethod: 'cash', paidAt: new Date() }, { new: true },
  );
  if (!order) return res.status(404).json({ error: 'Unpaid order not found in this workspace.' });
  io.to(restaurantRoom(req.auth.restaurantId)).emit('billing:settled', { orderId: order.id, method: 'cash', total: order.total });
  return res.json({ order, method: 'cash', status: 'paid' });
}));

app.post('/api/billing/:orderId/checkout', asyncRoute(async (req, res) => {
  const order = await Order.findOne({ _id: req.params.orderId, restaurantId: req.auth.restaurantId }).select('_id');
  if (!order) return res.status(404).json({ error: 'Order not found in this workspace.' });
  return res.status(503).json({ error: 'Online payments are not configured. Configure a provider and server-side signature verification before enabling checkout.' });
}));

io.use(async (socket, next) => {
  try {
    const token = socket.handshake.auth?.token;
    if (!process.env.JWT_SECRET) return next(new Error('Unauthorized'));
    if (token) {
      const claims = jwt.verify(token, process.env.JWT_SECRET);
      if (claims.scope !== 'hotel') return next(new Error('Unauthorized'));
      const staff = await Staff.findOne({ _id: claims.sub, restaurantId: claims.restaurantId, active: true }).select('_id restaurantId role tokenVersion');
      if (!staff || staff.tokenVersion !== claims.ver) return next(new Error('Unauthorized'));
      socket.data.restaurantId = String(staff.restaurantId);
      socket.data.staffSocket = true;
    } else if (socket.handshake.auth?.tableCode) {
      const table = await publicTable(String(socket.handshake.auth.tableCode));
      if (!table) return next(new Error('Invalid table QR code'));
      socket.data.restaurantId = String(table.restaurantId);
      socket.data.tableId = String(table._id);
    } else return next(new Error('Unauthorized'));
    return next();
  } catch {
    return next(new Error('Unauthorized'));
  }
});
io.on('connection', (socket) => {
  if (socket.data.staffSocket) socket.join(restaurantRoom(socket.data.restaurantId));
  else if (socket.data.tableId) socket.join(tableRoom(socket.data.tableId));
});

app.use((error, _req, res, _next) => {
  if (error?.code === 11000) return res.status(409).json({ error: 'That name or email is already in use in this workspace.' });
  if (error?.code === 'LIMIT_FILE_SIZE') return res.status(413).json({ error: 'Image must be 5 MB or smaller.' });
  if (error?.name === 'MulterError') return res.status(400).json({ error: 'The image upload could not be processed.' });
  const status = Number(error.status) || 500;
  if (status >= 500) console.error(error);
  return res.status(status).json({ error: status >= 500 ? 'A server error occurred.' : error.message });
});

function signToken(staff) {
  if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32) throw Object.assign(new Error('Server JWT_SECRET must be at least 32 characters.'), { status: 503 });
  return jwt.sign({ sub: staff.id, restaurantId: String(staff.restaurantId), role: staff.role, scope: 'hotel', ver: staff.tokenVersion || 0 }, process.env.JWT_SECRET, { expiresIn: '12h' });
}

function authenticate(req, res, next) {
  const [scheme, token] = String(req.headers.authorization || '').split(' ');
  if (scheme !== 'Bearer' || !token || !process.env.JWT_SECRET) return res.status(401).json({ error: 'Sign in to a restaurant workspace.' });
  try {
    const claims = jwt.verify(token, process.env.JWT_SECRET);
    if (claims.scope !== 'hotel' || !Types.ObjectId.isValid(claims.restaurantId)) return res.status(401).json({ error: 'Invalid session.' });
    return Staff.findOne({ _id: claims.sub, restaurantId: claims.restaurantId, active: true }).select('name role restaurantId tokenVersion').populate('restaurantId', 'status').then((staff) => {
      if (!staff || staff.tokenVersion !== claims.ver || staff.restaurantId.status === 'suspended') return res.status(401).json({ error: 'Your workspace access is no longer active.' });
      req.auth = { id: staff.id, name: staff.name, role: staff.role, restaurantId: String(staff.restaurantId._id) };
      return next();
    }).catch(next);
  } catch {
    return res.status(401).json({ error: 'Your session is invalid or expired.' });
  }
}

function requireRoles(...roles) {
  return (req, res, next) => roles.includes(req.auth.role) ? next() : res.status(403).json({ error: 'Your role cannot perform this action.' });
}

function tableRoom(tableId) { return `table:${tableId}`; }

const port = Number(process.env.PORT) || 5000;
server.listen(port, async () => {
  if (!process.env.MONGODB_URI) {
    console.warn('MONGODB_URI is not configured. API is running, but data routes require MongoDB.');
    return;
  }
  try {
    await mongoose.connect(process.env.MONGODB_URI);
    console.log(`MongoDB connected. API and realtime server listening on :${port}.`);
  } catch (error) {
    console.error('MongoDB connection failed:', error.message);
    process.exitCode = 1;
  }
});