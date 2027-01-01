import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [react()],
  test: {
    environment: "jsdom",
    globals: true,
    // With a database, files take turns: a recovery scan reads the unsent events of every test.
    fileParallelism: !process.env.PARTNER_A_DATABASE_URL,
    setupFiles: ["./web/test_setup.ts"],
    include: ["partners/**/*.test.ts", "shared/**/*.test.ts", "bff/**/*.test.ts", "web/**/*.test.{ts,tsx}"],
  },
});
