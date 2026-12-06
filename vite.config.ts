import { defineConfig } from "vite"
import react from "@vitejs/plugin-react"
import tailwindcss from "@tailwindcss/vite"
import path from "node:path"

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      "@": path.resolve(process.cwd(), "src"),
    },
  },
  build: {
    outDir: "dist",
    emptyOutDir: true,
    cssCodeSplit: true,
    rollupOptions: {
      input: {
        main: path.resolve(process.cwd(), "index.html"),
        login: path.resolve(process.cwd(), "login.html"),
        admin: path.resolve(process.cwd(), "admin.html"),
      },
    },
  },
  server: {
    port: 5173,
    proxy: {
      "/api": "http://127.0.0.1:8080",
      "/upload": "http://127.0.0.1:8080",
      "/file": "http://127.0.0.1:8080",
    },
  },
})
