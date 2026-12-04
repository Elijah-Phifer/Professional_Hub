import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// `npm run dashboard` builds this into dashboard/dist, which the hub server serves.
// For UI work with hot reload: run `npm run dashboard` in one terminal, `npm run dashboard:dev` in another.
export default defineConfig({
  root: import.meta.dirname,
  plugins: [react()],
  build: { outDir: "dist", emptyOutDir: true },
  server: { port: 5173, proxy: { "/api": { target: "http://localhost:4321", headers: { host: "localhost:4321" } } } },
});
