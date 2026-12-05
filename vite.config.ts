import { defineConfig } from "vitest/config";

// Classic JSX bound to the `React` each module imports from ./rt: the host's
// React instance, never a bundled one (a second React breaks hooks, and an
// import of "react" left in the bundle fails to load).
const JSX = { runtime: "classic", pragma: "React.createElement", pragmaFrag: "React.Fragment" } as const;

export default defineConfig({
  oxc: { jsx: JSX },
  build: {
    lib: { entry: "src/index.tsx", formats: ["es"], fileName: "index" },
    rollupOptions: { external: ["react", "react-dom"] },
    outDir: "dist",
    sourcemap: true,
  },
  plugins: [
    {
      // The face models' and the grouping worker are inlined into the bundle (faces/engine.ts);
      // the map Vite emits beside it would be a file nothing loads.
      name: "drop-inline-worker-map",
      generateBundle(_, bundle) {
        for (const name of Object.keys(bundle)) if (/^assets\/(face|cluster)-worker-.*\.map$/.test(name)) delete bundle[name];
      },
    },
  ],
  test: {
    include: ["test/**/*.test.{ts,tsx}"],
    environment: "jsdom",
  },
});
