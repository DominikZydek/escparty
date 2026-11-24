import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

function walkSourceFiles(dir: string, acc: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name === ".next") continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkSourceFiles(full, acc);
    } else if (/\.(ts|tsx|js|jsx)$/.test(entry.name)) {
      acc.push(full);
    }
  }
  return acc;
}

describe("codebase safety & asset invariants", () => {
  const root = process.cwd();
  const sourceFiles = [
    ...walkSourceFiles(path.join(root, "app")),
    ...walkSourceFiles(path.join(root, "components")),
    ...walkSourceFiles(path.join(root, "lib")),
    ...walkSourceFiles(path.join(root, "remotion")),
  ];

  it("has zero references to missing assets /fallback-postcard.jpg or /placeholder.png", () => {
    for (const file of sourceFiles) {
      const content = fs.readFileSync(file, "utf8");
      assert.equal(
        content.includes("fallback-postcard.jpg"),
        false,
        `Broken asset fallback-postcard.jpg referenced in ${file}`,
      );
      assert.equal(
        content.includes("placeholder.png"),
        false,
        `Broken asset placeholder.png referenced in ${file}`,
      );
    }
  });

  it("uses singleton Pusher client only (no raw new Pusher() outside lib/pusher.ts & lib/pusher-client.ts)", () => {
    const allowed = new Set([
      path.join(root, "lib", "pusher.ts"),
      path.join(root, "lib", "pusher-client.ts"),
    ]);

    for (const file of sourceFiles) {
      if (allowed.has(file)) continue;
      const content = fs.readFileSync(file, "utf8");
      assert.equal(
        /\bnew\s+Pusher\s*\(/.test(content),
        false,
        `Direct new Pusher() instantiation found in ${file}`,
      );
    }
  });

  it("has zero blocking window.alert() calls in components/ or app/", () => {
    const uiFiles = [
      ...walkSourceFiles(path.join(root, "app")),
      ...walkSourceFiles(path.join(root, "components")),
    ];

    for (const file of uiFiles) {
      const content = fs.readFileSync(file, "utf8");
      assert.equal(
        /\balert\s*\(/.test(content),
        false,
        `Blocking alert() found in ${file}`,
      );
    }
  });

  it("keeps fallback-postcard.png present in public/", () => {
    assert.equal(
      fs.existsSync(path.join(root, "public", "fallback-postcard.png")),
      true,
    );
  });
});
