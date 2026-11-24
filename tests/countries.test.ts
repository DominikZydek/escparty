import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  COUNTRIES,
  getCountryCode,
  getEnglishName,
  getFlagColors,
} from "../lib/countries.ts";

describe("countries & audio asset integrity", () => {
  it("resolves Czechia and Czech Republic to cz with valid colors and announcement MP3", () => {
    assert.equal(getCountryCode("Czechia"), "cz");
    assert.equal(getCountryCode("czechia"), "cz");
    assert.equal(getCountryCode("Czech Republic"), "cz");
    assert.equal(getEnglishName("Czechia"), "Czech Republic");
    assert.deepEqual(getFlagColors("Czechia"), ["#ffffff", "#d7141a"]);
  });

  it("maps every country in prisma/seed.ts to a valid countryCode with an existing MP3", () => {
    const seedPath = path.join(process.cwd(), "prisma", "seed.ts");
    const seedContent = fs.readFileSync(seedPath, "utf8");
    const seedCountries = [
      ...new Set(
        [...seedContent.matchAll(/country:\s*"([^"]+)"/g)].map((m) => m[1]),
      ),
    ];

    assert.ok(seedCountries.length > 0, "Expected seeded countries");

    const announcementsDir = path.join(
      process.cwd(),
      "public",
      "sounds",
      "country_announcements",
    );

    for (const country of seedCountries) {
      const code = getCountryCode(country);
      assert.notEqual(code, "xx", `Country "${country}" resolved to "xx"`);
      const mp3Path = path.join(announcementsDir, `${code.toLowerCase()}.mp3`);
      assert.equal(
        fs.existsSync(mp3Path),
        true,
        `Missing announcement MP3 for ${country} (${code})`,
      );
    }
  });

  it("ensures every entry in COUNTRIES has an announcement MP3", () => {
    const announcementsDir = path.join(
      process.cwd(),
      "public",
      "sounds",
      "country_announcements",
    );

    for (const c of COUNTRIES) {
      const mp3Path = path.join(
        announcementsDir,
        `${c.countryCode.toLowerCase()}.mp3`,
      );
      assert.equal(
        fs.existsSync(mp3Path),
        true,
        `Missing MP3 for ${c.name} (${c.countryCode})`,
      );
    }
  });
});
