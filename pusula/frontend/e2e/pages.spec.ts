import { expect, test } from "@playwright/test";
import { collectErrors, login } from "./helpers";

const PAGES: [string, string][] = [
  ["/", "Genel bakış"],
  ["/ogrenciler", "Öğrenciler"],
  ["/sinavlar", "Sınavlar"],
  ["/brans", "Branş analizi"],
  ["/uyarilar", "Erken uyarılar"],
  ["/rehberlik", "Rehberlik"],
  ["/raporlar", "Raporlar"],
  ["/yukle", "Sınav yükle"],
  ["/aktarimlar", "Aktarım geçmişi"],
  ["/karsilastir", "Sınav karşılaştırma"],
  ["/ayarlar", "Ayarlar"],
  ["/profil", "Profilim"],
];

test("yönetici tüm sayfaları hatasız açar", async ({ page }) => {
  const c = collectErrors(page);
  await login(page);
  for (const [path, heading] of PAGES) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 }).first(), path).toContainText(heading);
    await page.waitForLoadState("networkidle");
  }
  c.expectNone();
});

test("öğrenci profili sekmeleri ve sınav detayı açılır", async ({ page }) => {
  const c = collectErrors(page);
  await login(page);
  await page.goto("/ogrenciler");
  await page.locator("tbody tr[tabindex]").first().click();
  await page.waitForURL(/\/ogrenciler\/[0-9a-f-]+/);
  for (const tab of ["Dersler", "Sınav geçmişi", "Uyarılar", "Hedefler", "Rehberlik notları", "Veli görüşmeleri", "Yapay zekâ analizi", "Kayıt bilgileri"]) {
    await page.getByRole("tab", { name: new RegExp(`^${tab}`) }).click();
    await page.waitForLoadState("networkidle");
  }
  await page.goto("/sinavlar");
  await page.locator("tbody tr[tabindex]").first().click();
  await page.waitForURL(/\/sinavlar\/[0-9a-f-]+/);
  await page.getByRole("tab", { name: "Sıralama" }).click();
  await expect(page.locator("tbody tr").first()).toBeVisible();
  c.expectNone();
});

test("global arama Türkçe karakterden bağımsız bulur", async ({ page }) => {
  await login(page);
  const input = page.getByLabel("Öğrenci ara");
  await input.fill("ozturk");
  await expect(page.getByRole("option").first().or(page.locator("[role=listbox] a").first())).toBeVisible({ timeout: 10_000 });
});
