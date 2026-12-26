import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

// Relative paths, so the build works at any address.
export default defineConfig({ base: "./", plugins: [react()], test: { include: ["tests/**/*.test.{ts,mjs}"] } });
