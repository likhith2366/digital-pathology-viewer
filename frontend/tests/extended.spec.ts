import { test, expect } from "@playwright/test";
async function login(page: any, username = "reviewer") {
  await page.goto("/");
  await page.getByLabel("Username", { exact: true }).fill(username);
  await page.getByRole("button", { name: "Open workspace" }).click();
  await page.getByLabel("Search cases").fill("SYN-0001");
  await page.locator(".case-card").filter({ hasText: "SYN-0001" }).click();
  await expect(page.getByRole("heading", { name: "SYN-0001" })).toBeVisible();
}
test("drawing tools, undo redo, notes, scan isolation and exports", async ({
  page,
}) => {
  const suffix = Date.now().toString();
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await login(page);
  await page
    .getByLabel("Case notes", { exact: true })
    .fill("Reviewed synthetic sample");
  await page.getByRole("button", { name: "Save case", exact: true }).click();
  await page.getByLabel("Drawing tool").selectOption("rectangle");
  let box = (await page.locator("#slide-viewer").boundingBox())!;
  await page.mouse.move(box.x + box.width * 0.3, box.y + box.height * 0.3);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.6, box.y + box.height * 0.6, {
    steps: 10,
  });
  await page.mouse.up();
  await page
    .getByLabel("Region label", { exact: true })
    .fill("E2E rectangle " + suffix);
  await page.getByRole("button", { name: "Save region", exact: true }).click();
  await expect(
    page
      .locator(".annotation-row")
      .filter({ hasText: "E2E rectangle " + suffix }),
  ).toHaveCount(1);
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(
    page
      .locator(".annotation-row")
      .filter({ hasText: "E2E rectangle " + suffix }),
  ).toHaveCount(0);
  await page.getByRole("button", { name: "Redo", exact: true }).click();
  await expect(
    page
      .locator(".annotation-row")
      .filter({ hasText: "E2E rectangle " + suffix }),
  ).toHaveCount(1);
  await page.getByLabel("Drawing tool").selectOption("freehand");
  box = (await page.locator("#slide-viewer").boundingBox())!;
  await page.mouse.move(box.x + box.width * 0.4, box.y + box.height * 0.35);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.65, box.y + box.height * 0.55, {
    steps: 12,
  });
  await page.mouse.up();
  await page
    .getByLabel("Region label", { exact: true })
    .fill("E2E brush " + suffix);
  await page.getByRole("button", { name: "Save region", exact: true }).click();
  await expect(
    page.locator(".annotation-row").filter({ hasText: "E2E brush " + suffix }),
  ).toHaveCount(1);
  await page.getByLabel("Drawing tool").selectOption("point");
  await page.mouse.click(box.x + box.width * 0.5, box.y + box.height * 0.4);
  await page
    .getByLabel("Region label", { exact: true })
    .fill("E2E point " + suffix);
  await page.getByRole("button", { name: "Save region", exact: true }).click();
  await expect(
    page.locator(".annotation-row").filter({ hasText: "E2E point " + suffix }),
  ).toHaveCount(1);
  const row = page
    .locator(".annotation-row")
    .filter({ hasText: "E2E point " + suffix });
  await row.getByTitle("Edit annotation").click();
  await page
    .getByLabel("Region label", { exact: true })
    .fill("Edited point " + suffix);
  await page.getByRole("button", { name: "Save region", exact: true }).click();
  await expect(
    page
      .locator(".annotation-row")
      .filter({ hasText: "Edited point " + suffix }),
  ).toHaveCount(1);
  const snapshot = page.waitForEvent("download");
  await page.getByRole("button", { name: "Viewport PNG", exact: true }).click();
  expect((await snapshot).suggestedFilename()).toContain("viewport.png");
  const count = await page.locator(".annotation-row").count();
  await page
    .locator(".case-controls select")
    .first()
    .selectOption({ index: 1 });
  await expect(page.locator(".annotation-row")).toHaveCount(0);
  await page
    .locator(".case-controls select")
    .first()
    .selectOption({ index: 0 });
  await expect(page.locator(".annotation-row")).toHaveCount(count);
  await page.reload();
  await expect(page.getByLabel("Case notes", { exact: true })).toHaveValue(
    "Reviewed synthetic sample",
  );
  expect(errors).toEqual([]);
});
test("observer cannot draw or submit and administrator can manage registry", async ({
  page,
}) => {
  await login(page, "observer");
  await expect(
    page.getByRole("button", { name: "Run analysis" }),
  ).toBeDisabled();
  await expect(page.getByLabel("Drawing tool")).toBeDisabled();
  await page.getByRole("button", { name: "Sign out", exact: true }).click();
  await page.getByLabel("Username", { exact: true }).fill("admin");
  await page.getByRole("button", { name: "Open workspace" }).click();
  await page
    .getByRole("button", { name: "Operations and team", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Algorithm registry" }),
  ).toBeVisible();
  await expect(
    page.locator(".event").filter({ hasText: "Tissue Atlas" }),
  ).toHaveCount(4);
});

