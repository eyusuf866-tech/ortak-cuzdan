import { defineConfig, devices } from "@playwright/test";

/**
 * Uçtan uca testler çalışan bir PUSULA kurulumuna karşı koşar:
 *  - backend: http://localhost:8000 (sentetik demo verisiyle: backend/scripts/sentetik_demo.py)
 *  - frontend: E2E_BASE_URL (varsayılan http://localhost:3000)
 * Gerçek öğrenci verisi içeren bir veritabanında ÇALIŞTIRMAYIN: testler sınav yükler ve geri alır.
 */
export default defineConfig({
  testDir: "./e2e",
  timeout: 120_000,
  fullyParallel: false,
  workers: 1,
  reporter: [["list"]],
  use: {
    baseURL: process.env.E2E_BASE_URL || "http://localhost:3000",
    trace: "off",
    viewport: { width: 1440, height: 1000 },
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 1000 } } }],
});
