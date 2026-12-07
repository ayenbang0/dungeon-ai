import { defineConfig } from "vitest/config";

// Statistical and full-game tests simulate many turns; 5 s flakes under parallel load.
export default defineConfig({ test: { testTimeout: 20_000 } });
