import path from "node:path";
import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { Pool } from "pg";
import { loadEnvConfig } from "@next/env";
import {
  computeAvatarSyncPlan,
  readAvatarFilesFromDir,
} from "../lib/avatar-sync";

loadEnvConfig(process.cwd());

const connectionString = process.env.DIRECT_URL || process.env.DATABASE_URL;
const pool = new Pool({ connectionString });
const adapter = new PrismaPg(pool);
const prisma = new PrismaClient({ adapter });

async function main() {
  const avatarsDir = path.join(process.cwd(), "public", "avatars");
  const desired = readAvatarFilesFromDir(avatarsDir);

  if (desired.length === 0) {
    console.warn("No avatar files found in public/avatars. Aborting sync.");
    return;
  }

  const existing = await prisma.avatar.findMany();
  const plan = computeAvatarSyncPlan(desired, existing);

  if (
    plan.toCreate.length === 0 &&
    plan.toUpdateName.length === 0 &&
    plan.toDelete.length === 0
  ) {
    console.log("Avatars are already in sync.");
    return;
  }

  const summary = await prisma.$transaction(async (tx) => {
    const createdRows = [];
    for (const spec of plan.toCreate) {
      const created = await tx.avatar.create({
        data: {
          name: spec.name,
          url: spec.url,
        },
      });
      createdRows.push(created);
    }

    for (const update of plan.toUpdateName) {
      await tx.avatar.update({
        where: { id: update.id },
        data: { name: update.name },
      });
    }

    let reassignedPlayersCount = 0;
    const deleteIds = plan.toDelete.map((a) => a.id);

    if (deleteIds.length > 0) {
      const remainingExisting = existing.filter(
        (a) => !deleteIds.includes(a.id),
      );
      const replacement = createdRows[0] ?? remainingExisting[0];

      if (!replacement) {
        throw new Error(
          "Cannot delete all avatars without at least one active replacement.",
        );
      }

      const updatedPlayers = await tx.player.updateMany({
        where: { avatarId: { in: deleteIds } },
        data: { avatarId: replacement.id },
      });
      reassignedPlayersCount = updatedPlayers.count;

      await tx.avatar.deleteMany({
        where: { id: { in: deleteIds } },
      });
    }

    return {
      created: createdRows.map((a) => `${a.name} (${a.url})`),
      updated: plan.toUpdateName.map((a) => `${a.name} (${a.url})`),
      deleted: plan.toDelete.map((a) => `${a.name} (${a.url})`),
      reassignedPlayersCount,
    };
  });

  console.log("Avatar sync completed:");
  console.log("  Added:", summary.created);
  console.log("  Updated:", summary.updated);
  console.log("  Deleted:", summary.deleted);
  console.log("  Reassigned players:", summary.reassignedPlayersCount);
}

main()
  .catch((e) => {
    console.error("Failed to sync avatars:", e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
    await pool.end();
  });
