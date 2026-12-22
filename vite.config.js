import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import path from "path";

export default defineConfig({
  plugins: [react()],
  // 로컬 개발 시 /api/* (Vercel 서버 함수)를 배포 서버로 넘김
  server: {
    proxy: {
      "/api": { target: "https://brewlog-jade.vercel.app", changeOrigin: true },
    },
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
});
