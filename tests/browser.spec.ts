import { test, expect, chromium } from "@playwright/test";
test("isolated demo repairs a failed drive, retests it and prints evidence", async () => {
  test.setTimeout(60000);
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH,
    args: ["--no-sandbox"],
  });
  const p = await browser.newPage({ viewport: { width: 1366, height: 900 } });
  p.on("pageerror", console.error);
  const click = async (name: string) =>
    p
      .getByRole("button", { name, exact: true })
      .first()
      .click({ timeout: 8000 });
  await p.goto(process.env.BASE_URL || "http://127.0.0.1:8080");
  await click("Explore demo");
  await expect(p.getByText("System telemetry")).toBeVisible();
  await expect(p.getByText("72°C")).toBeVisible();
  if (process.env.SHOTS) await p.screenshot({ path: "/tmp/screen.png" });
  await p.locator(".queue button").filter({ hasText: "Studio PC" }).click();
  await p.locator("textarea").fill("Confirm drive installation");
  await p.getByLabel("Next stage").selectOption("VALIDATION");
  await click("Save update");
  await click("Run check");
  await click("Queue diagnostic");
  await expect(p.getByText("Simulated check passed")).toBeVisible({
    timeout: 18000,
  });
  await click("Repair case");
  await click("Compare");
  await expect(p.getByText("14 → 0")).toBeVisible();
  await click("Close");
  await p.locator("textarea").fill("Storage validation passed");
  await p.getByLabel("Next stage").selectOption("COMPLETED");
  await click("Save update");
  await expect(p.getByText("Completed", { exact: true })).toBeVisible();
  await click("Report");
  await expect(p.getByText("Simulated check passed")).toBeVisible();
  await click("Close");
  await p.setViewportSize({ width: 390, height: 844 });
  await p.locator(".mobile").click();
  await click("Overview");
  await expect(p.getByText("System telemetry")).toBeVisible();
  expect(
    await p.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(390);
  if (process.env.SHOTS) await p.screenshot({ path: "/tmp/mobile.png" });
  await browser.close();
});

test("device intake, simulated scan, repair, part installation and stock balance", async () => {
  test.setTimeout(70000);
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH,
    args: ["--no-sandbox"],
  });
  const p = await browser.newPage();
  const click = (name: string) =>
    p
      .getByRole("button", { name, exact: true })
      .first()
      .click({ timeout: 9000 });
  await p.goto(process.env.BASE_URL || "http://127.0.0.1:8080");
  await click("Explore demo");
  await click("Add device");
  await p.getByLabel("Device name").fill("Intake PC");
  await p.getByLabel("Model").fill("ATX");
  await click("Register device");
  await click("Scan");
  await click("Queue diagnostic");
  await expect(p.getByText("Simulated check passed")).toBeVisible({
    timeout: 18000,
  });
  await click("Device details");
  await expect(p.getByText("AMD Ryzen 7 7800X3D")).toBeVisible();
  await click("New repair");
  await p.getByLabel("Reported issue").fill("Replace PSU");
  await click("Open case");
  for (const target of ["DIAGNOSIS", "REPAIR"]) {
    await expect(
      p.getByLabel("Next stage").locator('option[value="' + target + '"]'),
    ).toHaveCount(1);
    await p.getByLabel("Finding or action").fill("Record " + target);
    await p.getByLabel("Next stage").selectOption(target);
    await click("Save update");
  }
  await click("Install part");
  await p.getByLabel("Repair note").fill("Replaced faulty supply");
  await click("Record installation");
  await expect(p.getByText(/Replaced faulty supply/)).toBeVisible();
  await click("Inventory");
  await expect(
    p
      .getByRole("row")
      .filter({ hasText: "PSU-750" })
      .getByText("1", { exact: true }),
  ).toBeVisible();
  await browser.close();
});

test("repair ticket opens the demo by keyboard without submitting credentials", async () => {
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH,
    args: ["--no-sandbox"],
  });
  try {
    const p = await browser.newPage({
      viewport: { width: 375, height: 812 },
      reducedMotion: "reduce",
    });
    const posts: string[] = [];
    p.on("request", (req) => {
      if (req.method() === "POST") posts.push(new URL(req.url()).pathname);
    });
    await p.goto(process.env.BASE_URL || "http://127.0.0.1:8080");
    const ticket = p.getByRole("button", {
      name: "Open Studio PC demo repair ticket",
    });
    await expect(ticket).toBeVisible();
    expect(await p.evaluate(() => document.documentElement.scrollWidth)).toBe(
      375,
    );
    const original = await ticket.evaluate(
      (el) => getComputedStyle(el).transform,
    );
    await p.getByRole("button", { name: "Explore demo" }).focus();
    await expect(ticket).toHaveCSS("transform", original);
    await ticket.press("Enter");
    await expect(p.getByText("System telemetry")).toBeVisible();
    expect(posts).toEqual(["/api/demo"]);
  } finally {
    await browser.close();
  }
});
