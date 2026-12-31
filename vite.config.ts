import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { VitePWA } from "vite-plugin-pwa";
import { execSync } from "node:child_process";

// 版本号：构建日期（北京时间）+ 提交号，显示在「关于」页
const buildDate = new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Shanghai" });
let commit = "dev";
try {
  commit = execSync("git rev-parse --short HEAD", { stdio: ["ignore", "pipe", "ignore"] }).toString().trim();
} catch {
  // 不在 git 仓库里构建时用 dev
}

// 部署到 GitHub Pages 的项目站点时设置 BASE_PATH=/<仓库名>/
export default defineConfig({
  base: process.env.BASE_PATH ?? "/",
  define: { __APP_VERSION__: JSON.stringify(`${buildDate} · ${commit}`) },
  plugins: [
    react(),
    VitePWA({
      registerType: "prompt",
      includeAssets: ["favicon.svg", "apple-touch-icon.png"],
      manifest: {
        name: "Korabli Pocket",
        short_name: "Korabli",
        description: "战舰世界俄服（Мир кораблей）舰船对比与战绩",
        lang: "zh-CN",
        start_url: ".",
        scope: ".",
        display: "standalone",
        orientation: "portrait",
        background_color: "#0e1621",
        theme_color: "#0e1621",
        icons: [
          { src: "icons/icon-192.png", sizes: "192x192", type: "image/png" },
          { src: "icons/icon-512.png", sizes: "512x512", type: "image/png" },
          { src: "icons/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
        ],
      },
      workbox: {
        // 舰船数据（data/*.json）也进离线缓存：没网也能对比
        globPatterns: ["**/*.{js,css,html,svg,png,webmanifest,json}"],
        maximumFileSizeToCacheInBytes: 6 * 1024 * 1024,
        // 官网船图：地址带校验码、换图就换地址，所以看过的直接用缓存（只留最近 80 张），没网也能看
        runtimeCaching: [{
          urlPattern: /^https:\/\/glossary\.korabli\.su\/icons\/vehicle\/large\//,
          handler: "CacheFirst",
          options: {
            cacheName: "ship-art",
            expiration: { maxEntries: 80, maxAgeSeconds: 90 * 24 * 3600 },
            cacheableResponse: { statuses: [0, 200] },
          },
        }, {
          // 商店插画：2560×1440 的 jpg，每张几百 KB，只留最近 30 张
          urlPattern: /^https:\/\/ops-media\.korabli\.su\/armory\/images\//,
          handler: "CacheFirst",
          options: {
            cacheName: "ship-armory-art",
            expiration: { maxEntries: 30, maxAgeSeconds: 90 * 24 * 3600 },
            cacheableResponse: { statuses: [0, 200] },
          },
        }, {
          // 官网新闻插画：1200×790，文件名是固定的 uuid，只留最近 30 张
          urlPattern: /^https:\/\/cdn-static\.korabli\.su\/media\/image\//,
          handler: "CacheFirst",
          options: {
            cacheName: "ship-news-art",
            expiration: { maxEntries: 30, maxAgeSeconds: 90 * 24 * 3600 },
            cacheableResponse: { statuses: [0, 200] },
          },
        }],
      },
    }),
  ],
});
