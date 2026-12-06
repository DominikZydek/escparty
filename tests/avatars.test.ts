import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";
import {
  computeAvatarSyncPlan,
  formatAvatarNameFromFilename,
  readAvatarFilesFromDir,
} from "../lib/avatar-sync.ts";

describe("avatars assets & DB sync helper", () => {
  const avatarsDir = path.join(process.cwd(), "public", "avatars");

  it("contains exactly the 12 expected avatar PNG files with removed artists excluded", () => {
    const files = fs.readdirSync(avatarsDir).sort();
    assert.deepEqual(files, [
      "alicja_szemplinska.png",
      "baby_lasagna.png",
      "erika_vikman.png",
      "jamala.png",
      "jann.png",
      "jerry_heil.png",
      "justyna_steczkowska.png",
      "kaarija.png",
      "kristian_kostov.png",
      "maruv.png",
      "nemo.png",
      "tynna.png",
    ]);

    assert.equal(files.includes("mydy.png"), false);
    assert.equal(files.includes("monokate.png"), false);
    assert.equal(files.includes("miriana_conte.png"), false);
  });

  it("verifies every avatar is a 1024x1024 RGBA PNG with transparent outer corners and opaque center", async () => {
    const files = fs.readdirSync(avatarsDir).sort();

    for (const file of files) {
      const fullPath = path.join(avatarsDir, file);
      const image = sharp(fullPath);
      const metadata = await image.metadata();

      assert.equal(metadata.format, "png", `${file} must be PNG`);
      assert.equal(metadata.width, 1024, `${file} width must be 1024`);
      assert.equal(metadata.height, 1024, `${file} height must be 1024`);
      assert.equal(metadata.channels, 4, `${file} must have 4 RGBA channels`);

      const { data } = await image.raw().toBuffer({ resolveWithObject: true });

      const alphaAt = (x: number, y: number) => data[(y * 1024 + x) * 4 + 3];

      assert.equal(alphaAt(0, 0), 0, `${file} top-left must be transparent`);
      assert.equal(alphaAt(1023, 0), 0, `${file} top-right must be transparent`);
      assert.equal(
        alphaAt(0, 1023),
        0,
        `${file} bottom-left must be transparent`,
      );
      assert.equal(
        alphaAt(1023, 1023),
        0,
        `${file} bottom-right must be transparent`,
      );
      assert.equal(alphaAt(512, 512), 255, `${file} center must be opaque`);
    }
  });

  it("formats avatar names and reads sorted entries from public/avatars", () => {
    assert.equal(formatAvatarNameFromFilename("tynna.png"), "Tynna");
    assert.equal(
      formatAvatarNameFromFilename("baby_lasagna.png"),
      "Baby Lasagna",
    );
    assert.equal(
      formatAvatarNameFromFilename("kristian_kostov.png"),
      "Kristian Kostov",
    );

    const parsed = readAvatarFilesFromDir(avatarsDir);
    assert.equal(parsed.length, 12);
    assert.deepEqual(parsed[1], {
      name: "Baby Lasagna",
      url: "/avatars/baby_lasagna.png",
    });
    assert.equal(
      parsed.some(
        (a) => a.name === "Kristian Kostov" && a.url === "/avatars/kristian_kostov.png",
      ),
      true,
    );
    assert.equal(
      parsed.some((a) => a.name === "Tynna" && a.url === "/avatars/tynna.png"),
      true,
    );
  });

  it("computes an accurate non-destructive sync plan and is idempotent when up to date", () => {
    const desired = readAvatarFilesFromDir(avatarsDir);
    const oldDbRows = [
      ...desired
        .filter(
          (a) =>
            !["/avatars/tynna.png", "/avatars/baby_lasagna.png", "/avatars/kristian_kostov.png"].includes(
              a.url,
            ),
        )
        .map((a, idx) => ({ id: `keep-${idx}`, name: a.name, url: a.url })),
      { id: "old-1", name: "Mydy", url: "/avatars/mydy.png" },
      { id: "old-2", name: "Monokate", url: "/avatars/monokate.png" },
      { id: "old-3", name: "Miriana Conte", url: "/avatars/miriana_conte.png" },
    ];

    const plan = computeAvatarSyncPlan(desired, oldDbRows);
    assert.deepEqual(
      plan.toCreate.map((a) => a.url).sort(),
      [
        "/avatars/baby_lasagna.png",
        "/avatars/kristian_kostov.png",
        "/avatars/tynna.png",
      ],
    );
    assert.deepEqual(plan.toUpdateName, []);
    assert.deepEqual(
      plan.toDelete.map((a) => a.url).sort(),
      [
        "/avatars/miriana_conte.png",
        "/avatars/monokate.png",
        "/avatars/mydy.png",
      ],
    );

    // Second run with synced DB produces empty plan
    const syncedDbRows = desired.map((a, idx) => ({
      id: `id-${idx}`,
      name: a.name,
      url: a.url,
    }));
    const idempotentPlan = computeAvatarSyncPlan(desired, syncedDbRows);
    assert.deepEqual(idempotentPlan, {
      toCreate: [],
      toUpdateName: [],
      toDelete: [],
    });
  });
});
