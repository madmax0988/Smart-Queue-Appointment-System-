const { PrismaClient } = require('@prisma/client');
const bcrypt = require('bcryptjs');

const prisma = new PrismaClient();

async function main() {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('Refusing to create demo accounts and data in production.');
  }

  const passwordHash = await bcrypt.hash('Password123!', 12);

  const admin = await prisma.user.upsert({
    where: { email: 'admin@smartqueue.dev' },
    update: {},
    create: { name: 'Alex Admin', email: 'admin@smartqueue.dev', passwordHash, role: 'ADMIN' },
  });

  const staff = await prisma.user.upsert({
    where: { email: 'staff@smartqueue.dev' },
    update: {},
    create: { name: 'Sam Staff', email: 'staff@smartqueue.dev', passwordHash, role: 'STAFF' },
  });

  const customer = await prisma.user.upsert({
    where: { email: 'customer@smartqueue.dev' },
    update: {},
    create: { name: 'Casey Customer', email: 'customer@smartqueue.dev', passwordHash, role: 'CUSTOMER' },
  });

  // Idempotent: re-running the seed must not create a duplicate organization.
  const existingOrg = await prisma.organization.findFirst({
    where: { name: 'Riverside General Clinic' },
    include: { services: true },
  });
  if (existingOrg) {
    console.log('Seed data already present; nothing to do.');
    return;
  }

  const org = await prisma.organization.create({
    data: {
      name: 'Riverside General Clinic',
      description: 'A multi-specialty outpatient clinic.',
      address: '12 Riverside Ave',
      operatingHours: 'Mon-Sat 9:00 AM - 5:00 PM',
      services: {
        create: [
          { name: 'General Consultation', description: 'Routine checkups and consultations.', durationMinutes: 15, capacityPerSlot: 1 },
          { name: 'Blood Test', description: 'Sample collection for lab tests.', durationMinutes: 10, capacityPerSlot: 2 },
        ],
      },
    },
    include: { services: true },
  });

  await prisma.staffAssignment.create({
    data: { staffId: staff.id, serviceId: org.services[0].id },
  });

  // Slots are generated on demand for the next 30 days. Admins can generate
  // farther-out slots explicitly.

  console.log('Seed complete.');
  console.log('Admin login: admin@smartqueue.dev / Password123!');
  console.log('Staff login: staff@smartqueue.dev / Password123!');
  console.log('Customer login: customer@smartqueue.dev / Password123!');
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
