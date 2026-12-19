import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { expect, test } from "@playwright/test";
import { collectErrors, login } from "./helpers";

const PY = process.env.E2E_PYTHON || path.resolve(__dirname, "../../backend/.venv/bin/python");

test("sentetik PDF yükleme, düzeltme, eşleştirme, kayıt ve geri alma", async ({ page }) => {
  const pdf = path.join(mkdtempSync(path.join(tmpdir(), "pusula-e2e-")), "sentetik.pdf");
  execFileSync(PY, [path.resolve(__dirname, "make_pdf.py"), pdf]);
  const truth = JSON.parse(readFileSync(pdf.replace(/\.pdf$/, ".json"), "utf8")) as { matematik_correct: number };
  const c = collectErrors(page);
  await login(page);

  await page.goto("/yukle");
  await page.locator("main select").nth(2).selectOption("1"); // merkez 1 (sentetik demo verisi)
  await page.getByPlaceholder("Örn. LGS Genel Deneme 3").fill("E2E Sentetik Deneme");
  await page.getByRole("button", { name: "Devam" }).click();
  await page.setInputFiles("input[type=file]", pdf);
  await page.getByRole("button", { name: /Yükle ve oku/ }).click();
  await page.getByText("Okunan satırlar").waitFor({ timeout: 60_000 });

  // Eksik hücreli satır "Hatalı" olarak işaretlenmeli ve panelden düzeltilebilmeli
  await page.getByRole("button", { name: /^Hatalı/ }).click();
  await page.locator("tbody tr td button.text-primary").first().click();
  await page.getByLabel("Matematik correct").fill(String(truth.matematik_correct));
  await page.getByRole("button", { name: "Değişiklikleri kaydet ve doğrula" }).click();
  await page.waitForLoadState("networkidle");
  await expect(page.getByRole("button", { name: /^Hatalı/ })).toHaveCount(0); // sıfır olunca filtre gizlenir
  await page.keyboard.press("Escape");

  // Yazım hatalı isim otomatik eşleşmemeli; şüpheli olarak sunulmalı
  await page.getByRole("button", { name: /^Şüpheli eşleşme/ }).click();
  await page.locator("tbody tr td button.text-primary").first().click();
  await page.getByRole("button", { name: "Bu öğrenci" }).first().click();
  await page.waitForLoadState("networkidle");
  await page.keyboard.press("Escape");

  // Kalan karar bekleyen satırlar varsa toplu "yeni öğrenci" yapılır
  const ready = page.getByRole("button", { name: "Onaya geç" });
  const enabled = await expect(ready).toBeEnabled({ timeout: 5_000 }).then(() => true, () => false);
  if (!enabled) {
    await page.getByRole("button", { name: /^Karar bekleyen/ }).click();
    await page.getByLabel("Görünenleri seç").check();
    await page.getByRole("button", { name: "Yeni öğrenci olarak ekle" }).click();
    await expect(ready).toBeEnabled({ timeout: 15_000 });
  }

  await page.getByRole("button", { name: "Onaya geç" }).click();
  await page.getByRole("button", { name: "Sınavı kaydet" }).click();
  await expect(page.getByText("Sınav kaydedildi").first()).toBeVisible({ timeout: 60_000 });

  await page.getByRole("button", { name: /Aktarımı geri al/ }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Geri al" }).click();
  await page.waitForURL(/aktarimlar/, { timeout: 30_000 });
  c.expectNone();
});
