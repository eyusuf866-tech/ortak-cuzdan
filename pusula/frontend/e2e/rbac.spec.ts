import { expect, test } from "@playwright/test";
import { ADMIN, login } from "./helpers";

const BRANCH = { email: "e2e-brans@pusula.local", password: "E2eBrans2026x" };

test.beforeAll(async ({ request }) => {
  await request.post("/api/auth/login", { data: ADMIN });
  const users = await (await request.get("/api/users")).json();
  const body = { email: BRANCH.email, full_name: "E2E Branş Öğretmeni", role: "branch", password: BRANCH.password, is_active: true, assignments: [{ center_id: 1, subject_code: "matematik" }] };
  const existing = users.find((u: { email: string }) => u.email === BRANCH.email);
  const r = existing ? await request.put(`/api/users/${existing.id}`, { data: body }) : await request.post("/api/users", { data: body });
  expect(r.ok()).toBeTruthy();
});

test("branş öğretmeni yalnızca izinli menüleri ve kendi dersini görür", async ({ page, request }) => {
  await login(page, BRANCH);
  const nav = page.getByRole("navigation");
  await expect(nav.getByRole("link", { name: "Branş analizi" })).toBeVisible();
  for (const hidden of ["Sınav yükle", "Ayarlar", "Erken uyarılar", "Aktarım geçmişi"]) await expect(nav.getByRole("link", { name: hidden })).toHaveCount(0);
  await expect(page.getByRole("link", { name: /Yeni sınav yükle/ })).toHaveCount(0);

  await page.goto("/brans");
  await expect(page.getByLabel("Ders").locator("option")).toHaveText(["Matematik"]);

  await page.goto("/yukle");
  await expect(page.getByText("Sınav yükleme yetkiniz yok")).toBeVisible();

  // Sunucu tarafı da reddetmeli
  const ctx = page.context().request;
  expect((await ctx.get("/api/users")).status()).toBe(403);
  expect((await ctx.get("/api/branch", { params: { subject_code: "turkce", exam_type_id: 1 } })).status()).toBe(403);
  void request;
});
