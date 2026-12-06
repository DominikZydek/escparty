import fs from "node:fs";
import path from "node:path";

export interface AvatarSpec {
  name: string;
  url: string;
}

export interface ExistingAvatar {
  id: string;
  name: string;
  url: string;
}

export interface AvatarSyncPlan {
  toCreate: AvatarSpec[];
  toUpdateName: ExistingAvatar[];
  toDelete: ExistingAvatar[];
}

export function formatAvatarNameFromFilename(filename: string): string {
  const nameWithoutExt = path.parse(filename).name;
  return nameWithoutExt
    .split(/[_-]/)
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
    .join(" ");
}

export function readAvatarFilesFromDir(avatarsDir: string): AvatarSpec[] {
  if (!fs.existsSync(avatarsDir)) {
    return [];
  }

  return fs
    .readdirSync(avatarsDir)
    .filter((file) => /\.(png|jpe?g|webp|gif)$/i.test(file))
    .map((file) => ({
      name: formatAvatarNameFromFilename(file),
      url: `/avatars/${file}`,
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export function computeAvatarSyncPlan(
  desired: AvatarSpec[],
  existing: ExistingAvatar[],
): AvatarSyncPlan {
  const existingByUrl = new Map(existing.map((a) => [a.url, a]));
  const desiredByUrl = new Map(desired.map((a) => [a.url, a]));

  const toCreate: AvatarSpec[] = [];
  const toUpdateName: ExistingAvatar[] = [];
  const toDelete: ExistingAvatar[] = [];

  for (const spec of desired) {
    const match = existingByUrl.get(spec.url);
    if (!match) {
      toCreate.push(spec);
    } else if (match.name !== spec.name) {
      toUpdateName.push({ id: match.id, name: spec.name, url: spec.url });
    }
  }

  for (const row of existing) {
    if (!desiredByUrl.has(row.url)) {
      toDelete.push(row);
    }
  }

  return { toCreate, toUpdateName, toDelete };
}
