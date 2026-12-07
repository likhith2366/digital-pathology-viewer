import { test, expect } from "@playwright/test";
test("reviewer can analyze, annotate, compare, review and export", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/");
  await page.getByRole("button", { name: "Open workspace" }).click();
  await page.getByLabel("Search cases").fill("SYN-0001");
  await page.locator(".case-card").filter({ hasText: "SYN-0001" }).click();
  await expect(page.getByRole("heading", { name: "SYN-0001" })).toBeVisible();
  await expect(page.locator("#slide-viewer canvas").first()).toBeVisible();
  const created = page.waitForResponse(
    (r) =>
      r.url().endsWith("/analysis-runs") && r.request().method() === "POST",
  );
  await page.getByRole("button", { name: "Run analysis" }).click();
  const firstRun = await (await created).json();
  await expect(page.locator(".provenance")).toContainText(
    firstRun.id.slice(0, 8),
  );
  await expect(page.locator(".status")).toHaveText("ready", { timeout: 30000 });
  await page.getByLabel("Heatmap", { exact: true }).check();
  await page.getByLabel("Mask", { exact: true }).check();
  await page.getByRole("button", { name: "Draw polygon", exact: true }).click();
  const viewer = page.locator("#slide-viewer");
  const box = (await viewer.boundingBox())!;
  for (const [x, y] of [
    [0.35, 0.35],
    [0.6, 0.4],
    [0.45, 0.65],
  ])
    await page.mouse.click(box.x + box.width * x, box.y + box.height * y);
  await page.getByRole("button", { name: "Save region", exact: true }).click();
  await expect(page.locator(".annotation-row").first()).toBeVisible();
  await page.getByRole("button", { name: "Accept", exact: true }).click();
  await expect(page.locator(".decision-note")).toContainText("accepted");
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "CSV", exact: true }).click();
  expect((await download).suggestedFilename()).toMatch(/\.csv$/);
  await page.locator(".field-label select").selectOption({ index: 1 });
  const reanalyzed = page.waitForResponse(
    (r) =>
      r.url().endsWith("/analysis-runs") && r.request().method() === "POST",
  );
  await page.getByRole("button", { name: "Run analysis" }).click();
  const secondRun = await (await reanalyzed).json();
  await expect(page.locator(".provenance")).toContainText(
    secondRun.id.slice(0, 8),
  );
  await expect(page.locator(".status")).toHaveText("ready", { timeout: 30000 });
  await page.locator(".compare select").selectOption({ index: 1 });
  await expect(page.locator(".compare p")).toContainText("Coverage delta");
  await page.screenshot({
    path: "test-results/slideflow-workspace.png",
    fullPage: true,
  });
  await page.reload();
  await expect(page.locator(".annotation-row").first()).toBeVisible();
  await page
    .getByRole("button", { name: "Audit history", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Workspace activity" }),
  ).toBeVisible();
  expect(errors).toEqual([]);
});
test("MedSync console dispatches a real run", async ({ page }) => {
  await page.goto("http://127.0.0.1:8001");
  await page.getByRole("button", { name: "Open pipeline console" }).click();
  await expect(page.locator("#workspace")).toBeVisible();
  await expect(page.getByRole("button", { name: "Create analysis run" })).toBeEnabled();
  const created = page.waitForResponse(
    (r) =>
      r.url().endsWith("/analysis-runs") && r.request().method() === "POST",
  );
  await page.getByRole("button", { name: "Create analysis run" }).click();
  const response = await created;
  expect(response.ok()).toBeTruthy();
  const run = await response.json();
  await expect(page.locator(`[data-run-id="${run.id}"] .state`)).toHaveText(
    "ready",
    { timeout: 30000 },
  );
  await page.screenshot({
    path: "test-results/medsync-console.png",
    fullPage: true,
  });
});
