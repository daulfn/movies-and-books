import { configDefaults, defineConfig } from "vitest/config";

/** These build the app or the connector, and the build tool refuses to run twice at once. So they take turns. */
const BUILDING = ["src/tests/backup.test.tsx", "src/tests/connector.test.ts"];

export default defineConfig({
  test: {
    environment: "jsdom",
    projects: [
      {
        extends: true,
        test: {
          name: "app", include: ["src/**/*.test.{ts,tsx}"], exclude: [...configDefaults.exclude, ...BUILDING],
          sequence: { groupOrder: 0 },
        },
      },
      {
        extends: true,
        test: { name: "building", include: BUILDING, fileParallelism: false, sequence: { groupOrder: 1 } },
      },
    ],
  },
});
