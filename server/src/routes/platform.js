import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import ExcelJS from 'exceljs';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';

const { Schema, model } = mongoose;
const adminSchema = new Schema({
  name: { type: String, required: true, trim: true, maxlength: 100 },
  email: { type: String, required: true, unique: true, lowercase: true, trim: true },
  passwordHash: { type: String, required: true, select: false },
  active: { type: Boolean, default: true },
  preferredLanguage: { type: String, enum: ['en', 'hi', 'kn'], default: 'en' },
  lastLoginAt: Date,
}, { timestamps: true });
const invoiceSchema = new Schema({
  restaurantId: { type: Schema.Types.ObjectId, ref: 'Restaurant', required: true, index: true },
  invoiceNumber: { type: String, required: true, unique: true },
  amount: { type: Number, required: true, min: 0 },
  currency: { type: String, default: 'INR' },
  status: { type: String, enum: ['due', 'paid', 'void'], default: 'due' },
  method: { type: String, default: '' },
  reference: { type: String, default: '' },
  periodStart: Date,
  periodEnd: Date,
  dueAt: Date,
  paidAt: Date,
}, { timestamps: true });
invoiceSchema.index({ restaurantId: 1, status: 1, dueAt: 1 });
const PlatformAdmin = model('PlatformAdmin', adminSchema);
const HotelInvoice = model('HotelInvoice', invoiceSchema);

const router = Router();
const asyncRoute = (handler) => (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);

router.post('/auth/login', asyncRoute(async (req, res) => {
  const { email, password } = req.body;
  if (!email || !password) return res.status(400).json({ error: 'Email and password are required.' });
  const admin = await PlatformAdmin.findOne({ email: String(email).toLowerCase().trim(), active: true }).select('+passwordHash');
  if (!admin || !await bcrypt.compare(password, admin.passwordHash)) return res.status(401).json({ error: 'Platform credentials are incorrect.' });
  if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32) return res.status(503).json({ error: 'Platform authentication is not configured.' });
  admin.lastLoginAt = new Date();
  await admin.save();
  const token = jwt.sign({ sub: admin.id, scope: 'platform', role: 'superadmin' }, process.env.JWT_SECRET, { expiresIn: '8h' });
  return res.json({ token, admin: { id: admin.id, name: admin.name, email: admin.email, role: 'superadmin', preferredLanguage: admin.preferredLanguage || 'en' } });
}));

router.use(asyncRoute(async (req, res, next) => {
  const [scheme, token] = String(req.headers.authorization || '').split(' ');
  if (scheme !== 'Bearer' || !token || !process.env.JWT_SECRET) return res.status(401).json({ error: 'Platform admin sign-in required.' });
  try {
    const claims = jwt.verify(token, process.env.JWT_SECRET);
    if (claims.scope !== 'platform' || claims.role !== 'superadmin') return res.status(403).json({ error: 'Platform admin access required.' });
    const admin = await PlatformAdmin.findOne({ _id: claims.sub, active: true }).select('_id name email preferredLanguage');
    if (!admin) return res.status(401).json({ error: 'Platform access has been disabled.' });
    req.platformAdmin = admin;
    return next();
  } catch {
    return res.status(401).json({ error: 'Platform session is invalid or expired.' });
  }
}));

router.get('/session', (req, res) => res.json({ admin: { id: req.platformAdmin.id, name: req.platformAdmin.name, email: req.platformAdmin.email, role: 'superadmin', preferredLanguage: req.platformAdmin.preferredLanguage || 'en' } }));

router.patch('/profile', asyncRoute(async (req, res) => {
  if (!['en', 'hi', 'kn'].includes(req.body.preferredLanguage)) return res.status(400).json({ error: 'Language must be en, hi, or kn.' });
  req.platformAdmin.preferredLanguage = req.body.preferredLanguage;
  await req.platformAdmin.save();
  return res.json({ admin: { id: req.platformAdmin.id, name: req.platformAdmin.name, email: req.platformAdmin.email, role: 'superadmin', preferredLanguage: req.platformAdmin.preferredLanguage } });
}));

router.get('/overview', asyncRoute(async (_req, res) => {
  const Restaurant = mongoose.model('Restaurant');
  const [hotelCounts, paid, due, monthly] = await Promise.all([
    Restaurant.aggregate([{ $group: { _id: '$status', count: { $sum: 1 } } }]),
    HotelInvoice.aggregate([{ $match: { status: 'paid' } }, { $group: { _id: null, total: { $sum: '$amount' }, count: { $sum: 1 } } }]),
    HotelInvoice.aggregate([{ $match: { status: 'due' } }, { $group: { _id: null, total: { $sum: '$amount' }, count: { $sum: 1 } } }]),
    Restaurant.aggregate([{ $match: { status: { $ne: 'suspended' } } }, { $group: { _id: null, total: { $sum: '$monthlyAmount' } } }]),
  ]);
  const counts = Object.fromEntries(hotelCounts.map((entry) => [entry._id || 'active', entry.count]));
  return res.json({ hotels: { total: Object.values(counts).reduce((sum, count) => sum + count, 0), active: (counts.active || 0) + (counts.trial || 0), suspended: counts.suspended || 0 }, paid: paid[0] || { total: 0, count: 0 }, due: due[0] || { total: 0, count: 0 }, monthlyRecurring: monthly[0]?.total || 0 });
}));

router.get('/hotels', asyncRoute(async (_req, res) => {
  const Restaurant = mongoose.model('Restaurant');
  const Staff = mongoose.model('Staff');
  const hotels = await Restaurant.find().select('name slug status city country contactName contactEmail phone plan monthlyAmount createdAt').sort({ createdAt: -1 }).lean();
  const ids = hotels.map((hotel) => hotel._id);
  const [staffCounts, paidTotals, latestInvoices] = await Promise.all([
    Staff.aggregate([{ $match: { restaurantId: { $in: ids } } }, { $group: { _id: '$restaurantId', staff: { $sum: 1 }, admins: { $sum: { $cond: { if: { $in: ['$role', ['hotel-superadmin', 'hotel-admin']] }, then: 1, else: 0 } } } } }]),
    HotelInvoice.aggregate([{ $match: { restaurantId: { $in: ids }, status: 'paid' } }, { $group: { _id: '$restaurantId', paidTotal: { $sum: '$amount' } } }]),
    HotelInvoice.find({ restaurantId: { $in: ids } }).sort({ createdAt: -1 }).select('restaurantId invoiceNumber amount status dueAt paidAt method reference').lean(),
  ]);
  const staffById = new Map(staffCounts.map((entry) => [String(entry._id), entry]));
  const paidById = new Map(paidTotals.map((entry) => [String(entry._id), entry.paidTotal]));
  const invoiceById = new Map();
  for (const invoice of latestInvoices) if (!invoiceById.has(String(invoice.restaurantId))) invoiceById.set(String(invoice.restaurantId), invoice);
  return res.json({ hotels: hotels.map((hotel) => ({ ...hotel, staffCount: staffById.get(String(hotel._id))?.staff || 0, adminCount: staffById.get(String(hotel._id))?.admins || 0, paidTotal: paidById.get(String(hotel._id)) || 0, latestInvoice: invoiceById.get(String(hotel._id)) || null })) });
}));

router.post('/hotels', asyncRoute(async (req, res) => {
  const { restaurantName, workspaceSlug, contactName, contactEmail, phone, city, country, plan, monthlyAmount, hotelAdminName, hotelAdminEmail, hotelAdminPassword } = req.body;
  const amount = Number(monthlyAmount);
  if (!restaurantName || !workspaceSlug || !contactName || !contactEmail || !hotelAdminName || !hotelAdminEmail || !hotelAdminPassword || hotelAdminPassword.length < 10 || !Number.isFinite(amount) || amount < 0) {
    return res.status(400).json({ error: 'Hotel details, a hotel-superadmin account, and a valid monthly amount are required.' });
  }
  const Restaurant = mongoose.model('Restaurant');
  const Staff = mongoose.model('Staff');
  const slug = String(workspaceSlug).toLowerCase().trim().replace(/[^a-z0-9-]/g, '-').replace(/-+/g, '-');
  if (await Restaurant.exists({ slug })) return res.status(409).json({ error: 'That workspace slug is already in use.' });
  const restaurant = await Restaurant.create({ name: restaurantName, slug, contactName, contactEmail, phone, city, country, plan: plan || 'Starter', monthlyAmount: amount, status: 'trial' });
  try {
    const admin = await Staff.create({ restaurantId: restaurant._id, name: hotelAdminName, email: hotelAdminEmail, passwordHash: await bcrypt.hash(hotelAdminPassword, 12), role: 'hotel-superadmin' });
    const invoice = amount > 0 ? await HotelInvoice.create({ restaurantId: restaurant._id, invoiceNumber: `WS-${new Date().getFullYear()}-${randomUUID().slice(0, 8).toUpperCase()}`, amount, status: 'due', dueAt: new Date(Date.now() + 7 * 86400000), periodStart: new Date(), periodEnd: new Date(Date.now() + 30 * 86400000) }) : null;
    return res.status(201).json({ hotel: { id: restaurant.id, name: restaurant.name, slug: restaurant.slug, status: restaurant.status }, hotelSuperadmin: { id: admin.id, name: admin.name, email: admin.email }, invoice });
  } catch (error) {
    await Staff.deleteMany({ restaurantId: restaurant._id });
    await HotelInvoice.deleteMany({ restaurantId: restaurant._id });
    await Restaurant.deleteOne({ _id: restaurant._id });
    throw error;
  }
}));

router.get('/hotels/:hotelId', asyncRoute(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.hotelId)) return res.status(404).json({ error: 'Hotel not found.' });
  const Restaurant = mongoose.model('Restaurant');
  const Staff = mongoose.model('Staff');
  const [hotel, team, invoices] = await Promise.all([
    Restaurant.findById(req.params.hotelId).lean(),
    Staff.find({ restaurantId: req.params.hotelId }).select('name email role active lastLoginAt createdAt').sort({ role: 1, name: 1 }).lean(),
    HotelInvoice.find({ restaurantId: req.params.hotelId }).sort({ createdAt: -1 }).lean(),
  ]);
  if (!hotel) return res.status(404).json({ error: 'Hotel not found.' });
  return res.json({ hotel, team, invoices });
}));

router.patch('/hotels/:hotelId/status', asyncRoute(async (req, res) => {
  if (!['active', 'trial', 'suspended'].includes(req.body.status)) return res.status(400).json({ error: 'Status must be active, trial, or suspended.' });
  const Restaurant = mongoose.model('Restaurant');
  const hotel = await Restaurant.findByIdAndUpdate(req.params.hotelId, { status: req.body.status }, { new: true }).select('name slug status');
  if (!hotel) return res.status(404).json({ error: 'Hotel not found.' });
  return res.json({ hotel });
}));

router.post('/hotels/:hotelId/invoices', asyncRoute(async (req, res) => {
  const Restaurant = mongoose.model('Restaurant');
  const hotel = await Restaurant.findById(req.params.hotelId).select('settings.currency');
  const amount = Number(req.body.amount);
  if (!hotel) return res.status(404).json({ error: 'Hotel not found.' });
  if (!Number.isFinite(amount) || amount <= 0) return res.status(400).json({ error: 'Invoice amount must be greater than zero.' });
  const invoice = await HotelInvoice.create({ restaurantId: hotel._id, invoiceNumber: `WS-${new Date().getFullYear()}-${randomUUID().slice(0, 8).toUpperCase()}`, amount, currency: req.body.currency || hotel.settings?.currency || 'INR', status: 'due', dueAt: req.body.dueAt ? new Date(req.body.dueAt) : new Date(Date.now() + 7 * 86400000), periodStart: req.body.periodStart ? new Date(req.body.periodStart) : new Date(), periodEnd: req.body.periodEnd ? new Date(req.body.periodEnd) : new Date(Date.now() + 30 * 86400000) });
  return res.status(201).json({ invoice });
}));

router.post('/hotels/:hotelId/invoices/:invoiceId/record-payment', asyncRoute(async (req, res) => {
  const invoice = await HotelInvoice.findOneAndUpdate({ _id: req.params.invoiceId, restaurantId: req.params.hotelId, status: 'due' }, {
    status: 'paid', method: String(req.body.method || 'bank-transfer').slice(0, 40), reference: String(req.body.reference || '').slice(0, 120), paidAt: new Date(),
  }, { new: true });
  if (!invoice) return res.status(404).json({ error: 'Due invoice not found for this hotel.' });
  return res.json({ invoice });
}));

router.get('/export/hotels.xlsx', asyncRoute(async (_req, res) => {
  const Restaurant = mongoose.model('Restaurant');
  const [hotels, invoices] = await Promise.all([
    Restaurant.find().select('name slug status city country contactName contactEmail phone plan monthlyAmount createdAt').sort({ name: 1 }).lean(),
    HotelInvoice.find().select('restaurantId invoiceNumber amount currency status method reference dueAt paidAt periodStart periodEnd').sort({ createdAt: -1 }).lean(),
  ]);
  const hotelById = new Map(hotels.map((hotel) => [String(hotel._id), hotel]));
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'Websone Labs';
  const hotelSheet = workbook.addWorksheet('Hotels');
  hotelSheet.columns = [
    { header: 'Hotel', key: 'name', width: 28 }, { header: 'Workspace', key: 'slug', width: 24 }, { header: 'Status', key: 'status', width: 14 },
    { header: 'Plan', key: 'plan', width: 16 }, { header: 'Monthly fee', key: 'monthlyAmount', width: 16 }, { header: 'Contact', key: 'contactName', width: 24 },
    { header: 'Contact email', key: 'contactEmail', width: 30 }, { header: 'Phone', key: 'phone', width: 18 }, { header: 'City', key: 'city', width: 20 }, { header: 'Country', key: 'country', width: 18 },
  ];
  hotelSheet.addRows(hotels);
  const paymentSheet = workbook.addWorksheet('Subscription ledger');
  paymentSheet.columns = [
    { header: 'Invoice', key: 'invoiceNumber', width: 24 }, { header: 'Hotel', key: 'hotel', width: 28 }, { header: 'Amount', key: 'amount', width: 16 },
    { header: 'Currency', key: 'currency', width: 12 }, { header: 'Status', key: 'status', width: 14 }, { header: 'Method', key: 'method', width: 20 },
    { header: 'Reference', key: 'reference', width: 26 }, { header: 'Due', key: 'dueAt', width: 20 }, { header: 'Paid at', key: 'paidAt', width: 20 },
  ];
  paymentSheet.addRows(invoices.map((invoice) => ({ ...invoice, hotel: hotelById.get(String(invoice.restaurantId))?.name || 'Unknown hotel' })));
  for (const sheet of workbook.worksheets) {
    sheet.views = [{ state: 'frozen', ySplit: 1 }];
    sheet.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
    sheet.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF18332F' } };
    sheet.autoFilter = { from: 'A1', to: `${String.fromCharCode(64 + sheet.columnCount)}1` };
  }
  const buffer = await workbook.xlsx.writeBuffer();
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', 'attachment; filename="websone-hotel-revenue.xlsx"');
  return res.send(Buffer.from(buffer));
}));

export default router;