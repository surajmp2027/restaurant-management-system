import 'dotenv/config';
import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';

const schema = mongoose.Schema;
const PlatformAdmin = mongoose.model('PlatformAdmin', new schema({ name: String, email: { type: String, unique: true }, passwordHash: String, active: Boolean, lastLoginAt: Date }));

if (!process.env.MONGODB_URI || !process.env.PLATFORM_ADMIN_EMAIL || !process.env.PLATFORM_ADMIN_PASSWORD || process.env.PLATFORM_ADMIN_PASSWORD.length < 10) {
  console.error('Set MONGODB_URI, PLATFORM_ADMIN_EMAIL and PLATFORM_ADMIN_PASSWORD (10+ characters) in server/.env before seeding.');
  process.exit(1);
}

await mongoose.connect(process.env.MONGODB_URI);
const platformEmail = String(process.env.PLATFORM_ADMIN_EMAIL).toLowerCase().trim();
if (await PlatformAdmin.exists({ email: platformEmail })) {
  console.error(`Platform admin ${platformEmail} already exists. Use the existing account; no password was changed.`);
} else {
  await PlatformAdmin.create({ name: process.env.PLATFORM_ADMIN_NAME || 'Websone Platform Admin', email: platformEmail, passwordHash: await bcrypt.hash(process.env.PLATFORM_ADMIN_PASSWORD, 12), active: true });
  console.log(`Platform superadmin created: ${platformEmail}`);
}
await mongoose.disconnect();