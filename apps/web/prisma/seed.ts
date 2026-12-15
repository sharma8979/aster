import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";

const prisma = new PrismaClient();

const CATEGORIES = [
  ["ssc", "SSC"], ["banking", "Banking"], ["upsc", "UPSC"], ["state-govt", "State Government Exams"],
  ["teaching", "Teaching Exams"], ["defence", "Defence Exams"], ["railways", "Railway Exams"],
  ["cs-it", "Computer Science & IT"], ["others", "Other Competitive Exams"],
] as const;

async function main() {
  for (const [i, [slug, name]] of CATEGORIES.entries()) {
    await prisma.examCategory.upsert({
      where: { slug },
      update: {},
      create: { slug, name, sortOrder: i, status: "PUBLISHED" },
    });
  }

  const email = process.env.SEED_SUPER_ADMIN_EMAIL;
  const password = process.env.SEED_SUPER_ADMIN_PASSWORD;
  if (!email || !password) {
    console.warn("SEED_SUPER_ADMIN_* not set – skipping super admin creation");
    return;
  }
  await prisma.user.upsert({
    where: { email },
    update: {},
    create: { email, name: "Super Admin", role: "SUPER_ADMIN", passwordHash: await bcrypt.hash(password, 12) },
  });
  console.log(`Seeded categories and super admin <${email}>`);
}

main().finally(() => prisma.$disconnect());
