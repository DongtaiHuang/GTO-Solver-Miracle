import { expect, test } from "@playwright/test";
test("mobile practice records and reopens verified attempts", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/training");
  await page.getByLabel("Benchmark").selectOption("tag");
  await page
    .getByLabel("Exercise", { exact: true })
    .selectOption({
      label:
        "Turn · BB vs BTN · K♥Q♥ · K♦ 7♥ 2♠ 10♣ · You act first · pot 550 · can bet 275",
    });
  await expect(page.getByText("Your hand")).toBeVisible();
  await expect(page.getByText("BTN raises to 250")).toBeVisible();
  await page
    .getByRole("button", { name: "Bet 275 (50% pot)", exact: true })
    .press("Enter");
  await expect(
    page.getByRole("heading", { name: "EV loss: 1.21 BB" }),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Inspect in Study" }),
  ).toBeVisible();
  const study=await page.context().newPage();
  await study.goto((await page.getByRole("link",{name:"Inspect in Study"}).getAttribute("href"))!);
  await expect(study.getByLabel("Supported exact scenario")).toHaveValue("ts-root-v1");
  await study.getByRole("button",{name:"Query exact strategy"}).click();
  await expect(study.getByLabel("Inspect combination")).toHaveValue("KhQh");
  await study.close();
  await page.getByRole("button", { name: "Retry exercise" }).click();
  await page.getByRole("button", { name: "Check", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Best action" }),
  ).toBeVisible();
  await page.reload();
  await page
    .getByText("Performance by session, street, position and scenario")
    .click();
  await expect(page.getByText(/Model · retry · 1\/1 graded/)).toBeVisible();
  const saved = await page.evaluate(() =>
    sessionStorage.getItem("miracle.training.v1"),
  );
  expect(JSON.parse(saved!).attempts).toHaveLength(2);
  await page
    .getByLabel("Replace from JSON")
    .setInputFiles({
      name: "invalid.json",
      mimeType: "application/json",
      buffer: Buffer.from(saved!.replace("120.574176", "123.574176")),
    });
  await expect(page.getByRole("main").getByRole("alert")).toContainText(
    "failed verification",
  );
  await page
    .getByLabel("Replace from JSON")
    .setInputFiles({
      name: "history.json",
      mimeType: "application/json",
      buffer: Buffer.from(saved!),
    });
  await expect(page.getByRole("main").getByRole("alert")).toHaveCount(0);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBeTruthy();
});
