import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import path from "path";

export default defineConfig({
  plugins: [react()],
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: ["./src/test/setup.ts"],
    coverage: {
      provider: "v8",
      reporter: ["text-summary", "text", "html"],
      // Server-side code: where access checks, crypto and audit live. UI is
      // covered by the browser QA pass instead.
      include: ["src/actions/**", "src/lib/**", "src/app/api/**", "src/proxy.ts", "scripts/**"],
      exclude: ["**/__tests__/**", "src/lib/supabase/**"],
      // Floor, not goal: fail CI if server-side coverage slips.
      thresholds: { lines: 80, statements: 80, functions: 75, branches: 60 },
    },
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
      "server-only": path.resolve(__dirname, "./node_modules/server-only/empty.js"),
    },
  },
});
