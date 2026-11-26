import react from "@vitejs/plugin-react"
import { defineConfig } from "vite"

// Serves the demo in `demo/`, which imports the package from `../src`.
export default defineConfig({
  root: "demo",
  plugins: [react()],
  // `root` is a subdirectory, so the demo's imports of `../src/**` climb out of it.
  server: {
    fs: { allow: [".."] },
  },
  build: {
    // Out of `demo/`, so a build never lands next to the sources it was built from.
    outDir: "../dist-demo",
    emptyOutDir: true,
  },
})
