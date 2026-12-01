import tailwindcss from "@tailwindcss/vite"
import react from "@vitejs/plugin-react"
import { defineConfig } from "vite"

export default defineConfig({
  server: {
    proxy: { "/api": process.env.F1LAB_API_URL ?? "http://127.0.0.1:8000" },
  },
  plugins: [
    react(),
    tailwindcss(),
  ],
  // Warm lazy dependencies before navigation so development optimization
  // cannot reload the page and reset the replay on the first 3D open.
  optimizeDeps: {
    include: ['recharts', '@react-three/fiber', '@react-three/drei', 'three', 'three/addons/utils/BufferGeometryUtils.js'],
  },
  resolve: {
    alias: {
      "@": import.meta.dirname + "/src",
    },
  },
})
