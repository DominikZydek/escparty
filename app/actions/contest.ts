"use server";

import prisma from "@/lib/prisma";

export async function getContests() {
  return await prisma.contest.findMany({
    where: {
      isOfficial: true,
    },
    orderBy: [{ year: "desc" }, { name: "asc" }],
  });
}

export async function createCustomContest(contestName: string) {
  const trimmed = contestName.trim();
  if (!trimmed) {
    throw new Error("Missing contest name");
  }

  return await prisma.contest.create({
    data: {
      name: trimmed.slice(0, 60),
      year: new Date().getFullYear(),
      isOfficial: false,
    },
  });
}