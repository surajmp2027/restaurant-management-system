import 'dotenv/config';
import { randomBytes } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

async function seedPlatformAdmin() {
  const { DATABASE_URL, PLATFORM_ADMIN_EMAIL, PLATFORM_ADMIN_PASSWORD, PLATFORM_ADMIN_NAME } = process.env;
  if (!DATABASE_URL || !PLATFORM_ADMIN_EMAIL || !PLATFORM_ADMIN_PASSWORD || PLATFORM_ADMIN_PASSWORD.length < 10) {
    console.error('Set DATABASE_URL, PLATFORM_ADMIN_EMAIL and PLATFORM_ADMIN_PASSWORD (10+ characters) in server/.env before seeding.');
    process.exit(1);
  }

  const platformEmail = String(PLATFORM_ADMIN_EMAIL).toLowerCase().trim();
  const existing = await prisma.platformAdmin.findUnique({ where: { email: platformEmail } });

  if (existing) {
    console.log(`Platform admin ${platformEmail} already exists.`);
  } else {
    await prisma.platformAdmin.create({
      data: {
        name: PLATFORM_ADMIN_NAME || 'Suraj Platform Admin',
        email: platformEmail,
        passwordHash: await bcrypt.hash(PLATFORM_ADMIN_PASSWORD, 12),
        active: true,
      },
    });
    console.log(`Platform superadmin created: ${platformEmail}`);
  }
}

async function seedDemoHotel() {
  const slug = 'fig-and-olive';
  let restaurant = await prisma.restaurant.findUnique({ where: { slug } });
  if (!restaurant) {
    restaurant = await prisma.restaurant.create({
      data: {
        name: 'Fig & Olive Bistro',
        slug,
        status: 'active',
        contactName: 'Maya Rao',
        contactEmail: 'admin@figandolive.demo',
        city: 'Bengaluru',
        country: 'India',
        plan: 'Pro',
        monthlyAmount: 4999,
        settings: { taxRate: 0.05, serviceCharge: 0, wifiSsid: 'FigOlive_Guest', wifiPassword: 'freshfood2026', currency: 'INR' },
      },
    });
    console.log('Created demo restaurant: Fig & Olive Bistro (slug: fig-and-olive)');
  }

  const staffAccounts = [
    { name: 'Maya Rao', email: 'admin@figandolive.demo', role: 'hotel-superadmin' },
    { name: 'Chef Arjun', email: 'kitchen@figandolive.demo', role: 'kitchen' },
    { name: 'Riya Floor', email: 'staff@figandolive.demo', role: 'staff' },
  ];
  const passwordHash = await bcrypt.hash('DemoHotel#2026', 12);
  for (const acc of staffAccounts) {
    await prisma.staff.upsert({
      where: { restaurantId_email: { restaurantId: restaurant.id, email: acc.email } },
      create: { restaurantId: restaurant.id, ...acc, passwordHash, active: true },
      update: {},
    });
  }

  const tableSpecs = [
    { label: 'Table 01', seats: 2, floor: 'Main dining room', positionX: 14, positionY: 18 },
    { label: 'Table 02', seats: 4, floor: 'Main dining room', positionX: 42, positionY: 18 },
    { label: 'Table 03', seats: 4, floor: 'Main dining room', positionX: 70, positionY: 18 },
    { label: 'Table 04', seats: 6, floor: 'Patio', positionX: 20, positionY: 55 },
  ];
  const createdTables = [];
  for (const spec of tableSpecs) {
    const t = await prisma.table.upsert({
      where: { restaurantId_label: { restaurantId: restaurant.id, label: spec.label } },
      create: {
        restaurantId: restaurant.id,
        publicCode: randomBytes(18).toString('base64url'),
        ...spec,
      },
      update: {},
    });
    createdTables.push(t);
  }

  const ingredientSpecs = [
    { name: 'Sourdough Dough', unit: 'g', stock: 5000, lowStockThreshold: 800, costPerUnit: 0.25 },
    { name: 'Burrata Cheese', unit: 'pcs', stock: 24, lowStockThreshold: 5, costPerUnit: 110 },
    { name: 'Espresso Beans', unit: 'g', stock: 2000, lowStockThreshold: 300, costPerUnit: 1.5 },
    { name: 'Chicken Breast', unit: 'g', stock: 6000, lowStockThreshold: 1000, costPerUnit: 0.45 },
  ];
  const ingredientsByName = new Map<string, { id: string; name: string; unit: string }>();
  for (const ing of ingredientSpecs) {
    const saved = await prisma.ingredient.upsert({
      where: { restaurantId_name: { restaurantId: restaurant.id, name: ing.name } },
      create: { restaurantId: restaurant.id, ...ing },
      update: {},
    });
    ingredientsByName.set(saved.name, saved);
  }

  const existingMenuCount = await prisma.menuItem.count({ where: { restaurantId: restaurant.id } });
  if (existingMenuCount === 0) {
    const dough = ingredientsByName.get('Sourdough Dough')!;
    const burrata = ingredientsByName.get('Burrata Cheese')!;
    const coffee = ingredientsByName.get('Espresso Beans')!;
    const chicken = ingredientsByName.get('Chicken Breast')!;

    await prisma.menuItem.createMany({
      data: [
        {
          restaurantId: restaurant.id,
          name: 'Truffle Burrata Flatbread',
          description: 'Wood-fired sourdough with creamy burrata, basil oil, and black truffle.',
          category: 'Small plates',
          price: 420,
          prepMinutes: 12,
          dietary: ['vegetarian'],
          allergens: ['dairy', 'gluten'],
          spiceLevel: 'none',
          portion: '6 slices',
          station: 'hot-line',
          options: [{ name: 'Crust', choices: [{ name: 'Classic Sourdough', priceDelta: 0 }, { name: 'Gluten-Free Base', priceDelta: 60 }] }],
          recipe: [
            { ingredientId: dough.id, ingredientName: dough.name, quantity: 220, unit: dough.unit },
            { ingredientId: burrata.id, ingredientName: burrata.name, quantity: 1, unit: burrata.unit },
          ],
          isAvailable: true,
        },
        {
          restaurantId: restaurant.id,
          name: 'Charred Herb Chicken',
          description: 'Flame-grilled chicken breast with lemon-garlic jus and baby potatoes.',
          category: 'Mains',
          price: 540,
          prepMinutes: 18,
          dietary: ['gluten-free'],
          allergens: [],
          spiceLevel: 'mild',
          portion: '300g',
          station: 'grill',
          options: [{ name: 'Spice', choices: [{ name: 'Mild Herb', priceDelta: 0 }, { name: 'Peri-Peri Glaze', priceDelta: 40 }] }],
          recipe: [{ ingredientId: chicken.id, ingredientName: chicken.name, quantity: 250, unit: chicken.unit }],
          isAvailable: true,
        },
        {
          restaurantId: restaurant.id,
          name: 'Iced Oat Cortado',
          description: 'Double ristretto over chilled oat milk.',
          category: 'Drinks',
          price: 220,
          happyHourPrice: 160,
          availableFrom: '15:00',
          availableTo: '19:00',
          prepMinutes: 5,
          dietary: ['vegan', 'dairy-free'],
          allergens: [],
          spiceLevel: 'none',
          portion: '240ml',
          station: 'bar',
          options: [{ name: 'Size', choices: [{ name: 'Regular', priceDelta: 0 }, { name: 'Large', priceDelta: 50 }] }],
          recipe: [{ ingredientId: coffee.id, ingredientName: coffee.name, quantity: 18, unit: coffee.unit }],
          isAvailable: true,
        },
        {
          restaurantId: restaurant.id,
          name: 'Bistro Lunch Combo',
          description: 'Flatbread + Iced Oat Cortado combo for one.',
          category: 'Mains',
          price: 560,
          isCombo: true,
          prepMinutes: 15,
          dietary: ['vegetarian'],
          allergens: ['dairy', 'gluten'],
          spiceLevel: 'none',
          portion: 'Combo',
          station: 'hot-line',
          options: [],
          recipe: [],
          isAvailable: true,
        },
      ],
    });
  }

  console.log(`Demo hotel ready. Guest QR example: /table/${createdTables[0]?.publicCode}`);
  console.log('Demo login -> Workspace: fig-and-olive | Email: admin@figandolive.demo | Password: DemoHotel#2026');
}

async function main() {
  await seedPlatformAdmin();
  if (process.argv.includes('--demo')) {
    await seedDemoHotel();
  }
}

main()
  .catch((error) => {
    console.error('Seed failed:', error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
