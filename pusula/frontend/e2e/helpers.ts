import { expect, type Page } from "@playwright/test";

export const ADMIN = { email: process.env.E2E_ADMIN_EMAIL || "admin@pusula.local", password: process.env.E2E_ADMIN_PASSWORD || "Pusula2026!" };

export async function login(page: Page, user = ADMIN) {
  await page.goto("/giris");
  await page.fill("input[type=email]", user.email);
  await page.fill("input[type=password]", user.password);
  await page.click("button[type=submit]");
  await page.waitForURL((u) => !u.pathname.startsWith("/giris"));
}

/** Sayfa hatalarını ve konsol hatalarını toplar */
export function collectErrors(page: Page) {
  const errs: string[] = [];
  page.on("pageerror", (e) => errs.push(`pageerror: ${e.message}`));
  page.on("console", (m) => {
    if (m.type() === "error") errs.push(`console: ${m.text()}`);
  });
  return {
    errs,
    expectNone: () => expect(errs, errs.join("\n")).toEqual([]),
  };
}
