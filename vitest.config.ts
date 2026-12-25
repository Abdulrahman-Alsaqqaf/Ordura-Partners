import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [react()],
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: ["./web/test_setup.ts"],
    include: ["partners/**/*.test.ts", "shared/**/*.test.ts", "bff/**/*.test.ts", "web/**/*.test.tsx"],
  },
});
