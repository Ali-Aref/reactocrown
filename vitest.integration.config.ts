import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      "react-native": fileURLToPath(
        new URL("./packages/react-native/test/react-native-stub.ts", import.meta.url),
      ),
      "@tanstack/react-query": fileURLToPath(
        new URL("./packages/react-query/node_modules/@tanstack/react-query", import.meta.url),
      ),
    },
  },
  test: {
    environment: "node",
    include: ["tests/integration/**/*.test.ts"],
    testTimeout: 30_000,
    hookTimeout: 30_000,
    clearMocks: true,
  },
});
