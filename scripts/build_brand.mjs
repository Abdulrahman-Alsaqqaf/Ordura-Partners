import { spawnSync } from "node:child_process";

const brand = process.argv[2];
if (brand !== "partner_a" && brand !== "partner_b") {
  console.error("Usage: node scripts/build_brand.mjs <partner_a|partner_b>");
  process.exit(1);
}

const outDir = `dist/${brand}`;

const tsc = spawnSync("npx", ["tsc", "--noEmit"], {
  stdio: "inherit",
  shell: process.platform === "win32",
});
if (tsc.status !== 0) {
  process.exit(tsc.status ?? 1);
}

const vite = spawnSync("npx", ["vite", "build", "--outDir", outDir], {
  stdio: "inherit",
  shell: process.platform === "win32",
  env: {
    ...process.env,
    VITE_PARTNER_BRAND: brand,
    VITE_LOCK_PARTNER_BRAND: "true",
  },
});
process.exit(vite.status ?? 1);
