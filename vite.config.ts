import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv } from "vite";

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");
  const bffTarget = env.PARTNER_BFF_PROXY_TARGET?.trim() || "http://127.0.0.1:8100";

  return {
    plugins: [react(), tailwindcss()],
    server: {
      host: "localhost",
      port: 5174,
      proxy: {
        "/api/sim": {
          target: bffTarget,
          changeOrigin: true,
        },
      },
    },
    build: {
      outDir: "dist",
      sourcemap: false,
      target: "es2022",
    },
  };
});
