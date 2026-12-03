import "dotenv/config";
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { createInterface } from "node:readline/promises";
import { stdin, stdout } from "node:process";
import { resolve } from "node:path";
import bcrypt from "bcryptjs";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client.js";

const salonSeed = {
  name: "L'Atelier Zayna",
  address: "Quartier Maârif, Casablanca, Maroc",
  ownerName: "Imane Alaoui",
};

const stylistSeeds = [
  { name: "Salma Berrada", emailPrefix: "salma" },
  { name: "Yassine El Amrani", emailPrefix: "yassine" },
  { name: "Nadia Bennani", emailPrefix: "nadia" },
];

const serviceSeeds = [
  { name: "Brushing", description: "Shampooing et brushing.", price: 100, duration: 45 },
  { name: "Coupe et brushing", description: "Coupe, shampooing et brushing.", price: 180, duration: 60 },
  { name: "Coloration", description: "Coloration complète, hors techniques spéciales.", price: 450, duration: 120 },
  { name: "Soin capillaire", description: "Soin nourrissant et coiffage.", price: 250, duration: 60 },
  { name: "Manucure classique", description: "Manucure avec pose de vernis classique.", price: 120, duration: 45 },
  { name: "Épilation des sourcils", description: "Mise en forme des sourcils.", price: 60, duration: 20 },
];

const openDays = [1, 2, 3, 4, 5, 6];
const credentialsPath = resolve(process.cwd(), "seed-credentials.local.json");

function getDatabaseTarget(connectionString: string): string {
  const url = new URL(connectionString);
  if (!["postgres:", "postgresql:"].includes(url.protocol)) {
    throw new Error("DATABASE_URL must be a PostgreSQL connection URL");
  }
  if (url.hostname.includes("-pooler")) {
    throw new Error("Use Neon's direct connection URL for migrations and seeding; pooled URLs are for the running app");
  }

  const database = url.pathname.replace(/^\/+/, "");
  if (!url.hostname || !database) {
    throw new Error("DATABASE_URL must include a database host and name");
  }

  return `${url.hostname}/${database}`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function getSavedCredentials(filePath: string): { database: string; ownerEmail: string } {
  const saved: unknown = JSON.parse(readFileSync(filePath, "utf8"));
  if (
    !isRecord(saved)
    || typeof saved.database !== "string"
    || !isRecord(saved.owner)
    || typeof saved.owner.email !== "string"
  ) {
    throw new Error("The local credentials file is invalid; refusing to seed");
  }
  return { database: saved.database, ownerEmail: saved.owner.email };
}

async function confirmDatabase(target: string): Promise<void> {
  if (!stdin.isTTY || !stdout.isTTY) {
    throw new Error("Run this seed command in an interactive terminal so you can confirm the database target");
  }

  const prompt = createInterface({ input: stdin, output: stdout });
  try {
    const confirmation = await prompt.question(
      `This will add fictional starter records to ${target}.\nType the exact target to continue: `,
    );
    if (confirmation !== target) {
      throw new Error("Database target confirmation did not match; no data was written");
    }
  } finally {
    prompt.close();
  }
}

async function main(): Promise<void> {
  const connectionString = process.env.DATABASE_URL?.trim();
  if (!connectionString) throw new Error("DATABASE_URL is required");

  const target = getDatabaseTarget(connectionString);
  await confirmDatabase(target);

  const adapter = new PrismaPg({ connectionString });
  const prisma = new PrismaClient({ adapter });

  try {
    await prisma.$connect();

    if (existsSync(credentialsPath)) {
      const savedCredentials = getSavedCredentials(credentialsPath);
      if (savedCredentials.database !== target) {
        throw new Error(
          `The local credentials file belongs to ${savedCredentials.database}, not ${target}; refusing to continue`,
        );
      }
      const existingOwner = await prisma.user.findUnique({
        where: { email: savedCredentials.ownerEmail },
        include: { ownedSalon: true },
      });
      if (existingOwner?.role === "OWNER" && existingOwner.ownedSalon) {
        console.log(`Starter records already exist in ${target}; no changes made.`);
        return;
      }
      throw new Error(
        `Credentials file exists but its owner was not found in ${target}; refusing to create duplicate accounts`,
      );
    }

    const existingCounts = await Promise.all([
      prisma.salon.count(),
      prisma.user.count(),
      prisma.service.count(),
      prisma.workingHours.count(),
      prisma.reservation.count(),
    ]);
    if (existingCounts.some((count) => count > 0)) {
      throw new Error(`The database ${target} already contains application data; refusing to seed over it`);
    }

    const suffix = randomBytes(5).toString("hex");
    const ownerAccount = {
      role: "OWNER" as const,
      name: salonSeed.ownerName,
      email: `owner-${suffix}@example.com`,
      password: randomBytes(24).toString("base64url"),
    };
    const staffAccounts = stylistSeeds.map((stylist) => ({
      role: "STAFF" as const,
      name: stylist.name,
      email: `${stylist.emailPrefix}-${suffix}@example.com`,
      password: randomBytes(24).toString("base64url"),
    }));
    const ownerPasswordHash = await bcrypt.hash(ownerAccount.password, 10);
    const staffRecords = await Promise.all(
      staffAccounts.map(async (account) => ({
        ...account,
        passwordHash: await bcrypt.hash(account.password, 10),
      })),
    );

    const credentialFile = {
      warning: "Fictional Morocco-localized starter records. Replace with verified business information before public launch.",
      salon: salonSeed.name,
      database: target,
      owner: ownerAccount,
      staff: staffAccounts,
    };

    writeFileSync(credentialsPath, `${JSON.stringify(credentialFile, null, 2)}\n`, {
      encoding: "utf8",
      flag: "wx",
      mode: 0o600,
    });

    try {
      await prisma.$transaction(async (tx) => {
        const owner = await tx.user.create({
          data: {
            name: ownerAccount.name,
            email: ownerAccount.email,
            passwordHash: ownerPasswordHash,
            role: "OWNER",
          },
        });

        const salon = await tx.salon.create({
          data: {
            name: salonSeed.name,
            address: salonSeed.address,
            ownerId: owner.id,
          },
        });

        const staffUsers = [];
        for (const account of staffRecords) {
          const staff = await tx.user.create({
            data: {
              name: account.name,
              email: account.email,
              passwordHash: account.passwordHash,
              role: "STAFF",
              salonId: salon.id,
            },
          });
          staffUsers.push(staff);
        }

        for (const service of serviceSeeds) {
          await tx.service.create({ data: { ...service, salonId: salon.id } });
        }

        for (const staff of staffUsers) {
          for (const dayOfWeek of openDays) {
            await tx.workingHours.create({
              data: { staffId: staff.id, dayOfWeek, startTime: "09:00", endTime: "18:00" },
            });
          }
        }
      }, { maxWait: 15_000, timeout: 60_000 });
    } catch (error) {
      unlinkSync(credentialsPath);
      throw error;
    }

    console.log(`Created ${salonSeed.name} with ${stylistSeeds.length} stylists and ${serviceSeeds.length} services.`);
    console.log(`Save the generated login details from ${credentialsPath}.`);
    console.log("The account emails use the reserved example.com domain and cannot receive email.");
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error: unknown) => {
  console.error("Starter data creation failed:", error);
  process.exitCode = 1;
});
