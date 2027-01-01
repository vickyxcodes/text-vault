import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";

const password = "Example-Test-Password-2026!";
const auth = "http://127.0.0.1:9099";
const address = () => "vault-" + randomUUID() + "@example.test";
const addButton = (page) => page.getByRole("button", { name: "New snippet", exact: true });
const card = (page, title) => page.locator(".text-block").filter({ hasText: title });

async function chooseView(page, name) {
  await page.getByRole("button", { name, exact: true }).click();
}

async function logout(page) {
  await chooseView(page, "Settings");
  await chooseView(page, "Log Out");
}

async function cardAction(page, title, action) {
  const item = card(page, title);
  await item.getByLabel("Actions for " + title).click();
  await item.getByRole("button", { name: action, exact: true }).click();
}

async function openReader(page, title) {
  await card(page, title).getByRole("button", { name: title, exact: true }).click();
  const inline = page.getByRole("complementary", { name: "Snippet reader" });
  return await inline.isVisible() ? inline : page.getByRole("dialog");
}

async function oob(request, email, type) {
  let link;
  await expect.poll(async () => {
    const response = await request.get(auth + "/emulator/v1/projects/demo-text-vault/oobCodes");
    const { oobCodes } = await response.json();
    link = oobCodes.find((code) => code.email === email && code.requestType === type)?.oobLink;
    return link;
  }).toBeTruthy();
  return new URL(link);
}

async function signUp(page, email) {
  await page.goto("/");
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign Up" }).click();
  await expect(page.getByText("Verification email sent.")).toBeVisible();
}

async function verify(page, request, email) {
  const link = await oob(request, email, "VERIFY_EMAIL");
  expect((await request.get(link.href)).ok()).toBeTruthy();
  await page.getByRole("button", { name: "Check verification" }).click();
  await expect(addButton(page)).toBeEnabled({ timeout: 15_000 });
}

async function signIn(page, email, secret = password) {
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(secret);
  await page.getByRole("button", { name: "Log In" }).click();
  await expect(addButton(page)).toBeEnabled({ timeout: 15_000 });
}

async function addSnippet(page, title, content) {
  await addButton(page).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Nickname").fill(title);
  await dialog.getByLabel("Your Text").fill(content);
  await dialog.getByRole("combobox", { name: /^Tags/ }).fill("work, sample");
  await dialog.getByRole("button", { name: "Save Text" }).click();
  await expect(dialog).toBeHidden();
  await expect(card(page, title)).toHaveCount(1);
}

test("email gate, recovery and account switching protect saved snippets", async ({ page, request }) => {
  const first = address();
  await signUp(page, first);
  await expect(addButton(page)).toBeHidden();
  await verify(page, request, first);
  await addSnippet(page, "Private example", "Private content");
  await page.reload();
  await expect(card(page, "Private example")).toBeVisible();
  await logout(page);

  await page.getByLabel("Email address").fill(first);
  await page.getByRole("button", { name: "Reset password" }).click();
  await expect(page.getByText("If this email has an account", { exact: false })).toBeVisible();
  const link = await oob(request, first, "PASSWORD_RESET");
  const newPassword = "Example-Replacement-Password-2026!";
  link.searchParams.set("newPassword", newPassword);
  expect((await request.get(link.href)).ok()).toBeTruthy();

  const second = address();
  await signUp(page, second);
  await verify(page, request, second);
  await expect(card(page, "Private example")).toHaveCount(0);
  await logout(page);

  await signIn(page, first, newPassword);
  await expect(card(page, "Private example")).toBeVisible();
});

test("keyboard, responsive layout, CRUD, history, import and stale draft", async ({ page, context, request }) => {
  async function edit(target, body) {
    await cardAction(target, "Welcome template", "Edit");
    await target.getByRole("dialog").getByLabel("Content", { exact: true }).fill(body);
  }

  const email = address();
  await signUp(page, email);
  await verify(page, request, email);

  await expect(addButton(page)).toBeFocused();
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByLabel("Nickname")).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(dialog.getByRole("button", { name: "Close dialog" })).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(dialog.getByRole("button", { name: "Save Text" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(addButton(page)).toBeFocused();

  await addSnippet(page, "Welcome template", "Original body");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
    await page.evaluate(() => document.documentElement.clientWidth),
  );
  await chooseView(page, "work");
  await expect(page.getByRole("button", { name: "Clear filters" })).toBeVisible();
  await expect(card(page, "Welcome template")).toBeVisible();
  const reader = await openReader(page, "Welcome template");
  await reader.getByRole("button", { name: "Pin in work", exact: true }).click();
  await expect(reader).toContainText("Pinned in work");
  if (await page.getByRole("dialog").isVisible()) await page.keyboard.press("Escape");
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await card(page, "Welcome template").getByRole("button", { name: "Copy Text" }).click();
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe("Original body");
  await page.getByRole("button", { name: "Clear filters" }).click();

  const other = await context.newPage();
  await other.goto("/");
  await expect(card(other, "Welcome template")).toBeVisible();
  await edit(page, "My unsaved draft");
  await edit(other, "Saved on second tab");
  await other.getByRole("button", { name: "Save Changes", exact: false }).click();
  await expect(card(other, "Welcome template")).toContainText("Saved on second tab");
  await expect(card(other, "Welcome template").getByLabel("Actions for Welcome template")).toBeFocused();
  await page.getByRole("button", { name: "Save Changes", exact: false }).click();
  await expect(dialog.getByRole("alert")).toContainText("changed on another device");
  await expect(dialog.getByLabel("Content", { exact: true })).toHaveValue("My unsaved draft");
  await page.keyboard.press("Escape");
  await expect(card(page, "Welcome template")).toContainText("Saved on second tab");
  await other.close();

  page.on("dialog", (prompt) => prompt.accept());
  await cardAction(page, "Welcome template", "Version History");
  await dialog.getByRole("button", { name: "Restore this version" }).click();
  await expect(card(page, "Welcome template")).toContainText("Original body");
  await cardAction(page, "Welcome template", "Find and replace");
  await dialog.locator("#replace-this").fill("Original");
  await dialog.locator("#with-this").fill("Replaced");
  await dialog.locator("#execute-replace-btn").click();
  await expect(card(page, "Welcome template")).toContainText("Replaced body");

  await cardAction(page, "Welcome template", "Move to Trash");
  await expect(card(page, "Welcome template")).toHaveCount(0);
  await chooseView(page, "Trash");
  await cardAction(page, "Welcome template", "Restore");
  await chooseView(page, "Library");
  await expect(card(page, "Welcome template")).toBeVisible();
  await cardAction(page, "Welcome template", "Move to Trash");
  await chooseView(page, "Trash");
  await cardAction(page, "Welcome template", "Delete Forever");
  await expect(page.getByText("Trash is empty.")).toBeVisible();

  await chooseView(page, "Library");
  await chooseView(page, "Settings");
  const chooserPromise = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Import Backup" }).click();
  const chooser = await chooserPromise;
  await chooser.setFiles({
    name: "legacy.json", mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify({ texts: [{ nickname: "Imported snippet", content: "Imported body" }] })),
  });
  await expect(page.getByText("Backup imported.")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(card(page, "Imported snippet")).toContainText("Imported body");
  await chooseView(page, "Settings");
  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download Backup" }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/^TextVault-Backup-/u);
});

test("templates, fill and copy, search, favorites, and layout", async ({ page, context, request }) => {
  const email = address();
  await signUp(page, email);
  await verify(page, request, email);
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);

  await page.getByRole("button", { name: "Templates", exact: true }).click();
  await page.getByRole("button", { name: /Follow-up email/u }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByLabel("Nickname")).toHaveValue("Follow-up email");
  await dialog.getByRole("button", { name: "Save Text" }).click();
  const snippet = card(page, "Follow-up email");
  await expect(snippet).toBeVisible();
  await snippet.getByRole("button", { name: "Fill & copy" }).click();
  await dialog.getByLabel("first_name", { exact: true }).fill("Ada");
  await dialog.getByLabel("topic", { exact: true }).fill("the release");
  await dialog.getByLabel("sender", { exact: true }).fill("Vicky");
  await dialog.getByRole("button", { name: "Copy filled text" }).click();
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toContain("Hi Ada,");
  await expect(snippet).toContainText("{{first_name}}");

  await snippet.getByRole("button", { name: "Add to favorites" }).click();
  await expect(snippet.getByRole("button", { name: "Remove from favorites" })).toBeVisible();
  await page.reload();
  await expect(snippet).toBeVisible();
  await chooseView(page, "Favorites");
  await expect(snippet).toBeVisible();
  await page.getByRole("button", { name: "List layout" }).click();
  await expect(page.locator("#text-blocks")).toHaveAttribute("data-layout", "list");

  await page.keyboard.press("Control+k");
  const search = page.getByRole("searchbox", { name: "Search snippets" });
  await expect(search).toBeFocused();
  await search.fill("#email release");
  await expect(page.getByText("No matching snippets")).toBeVisible();
  await search.fill("#email follow-up");
  await expect(snippet).toBeVisible();
  await page.getByRole("button", { name: "Clear filters" }).click();
  const reader = await openReader(page, "Follow-up email");
  await expect(reader.getByLabel("Snippet text")).toContainText("{{topic}}");
  if (await dialog.isVisible()) await page.keyboard.press("Escape");
  await snippet.getByRole("button", { name: "Remove from favorites" }).click();
  await expect(page.getByText("No favorites yet")).toBeVisible();
});


test("plain, modifier and checkbox tag selection use the same AND filter", async ({ page, request }) => {
  const email = address();
  await signUp(page, email);
  await verify(page, request, email);
  await addSnippet(page, "Shared notes", "Both tags");
  await addButton(page).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Nickname").fill("Work only");
  await dialog.getByLabel("Your Text").fill("Single tag");
  await dialog.getByRole("combobox", { name: /^Tags/ }).fill("work");
  await dialog.getByRole("button", { name: "Save Text" }).click();
  await expect(card(page, "Work only")).toBeVisible();

  const work = page.getByRole("button", { name: "work", exact: true });
  const sample = page.getByRole("button", { name: "sample", exact: true });
  await work.click();
  await sample.click({ modifiers: ["Control"] });
  await expect(work).toHaveAttribute("aria-pressed", "true");
  await expect(sample).toHaveAttribute("aria-pressed", "true");
  await expect(card(page, "Work only")).toHaveCount(0);
  await work.click();
  await expect(sample).toHaveAttribute("aria-pressed", "false");
  await expect(card(page, "Work only")).toBeVisible();

  await page.getByRole("button", { name: /^Filter tags/ }).click();
  await dialog.getByRole("checkbox", { name: "sample" }).check();
  await dialog.getByRole("button", { name: "Apply tags" }).click();
  await expect(card(page, "Work only")).toHaveCount(0);
  await expect(card(page, "Shared notes")).toBeVisible();
  await page.getByRole("button", { name: /^Filter tags/ }).click();
  await dialog.getByRole("button", { name: "Clear tags" }).click();
  await dialog.getByRole("button", { name: "Apply tags" }).click();
  await expect(card(page, "Work only")).toBeVisible();
  await expect(page.getByRole("button", { name: "Open navigation" })).toHaveCount(0);

  await page.setViewportSize({ width: 375, height: 520 });
  const copy = card(page, "Shared notes").getByRole("button", { name: "Copy Text" });
  await copy.evaluate((button) => {
    const dock = document.getElementById("workspace-navigation");
    window.scrollBy(0, button.getBoundingClientRect().bottom - dock.getBoundingClientRect().top - 24);
    button.focus({ preventScroll: true });
  });
  await expect(copy).toBeFocused();
  await expect.poll(() => copy.evaluate((button) => {
    const dock = document.getElementById("workspace-navigation");
    return button.getBoundingClientRect().bottom <= dock.getBoundingClientRect().top;
  })).toBe(true);
});


test("new snippets inherit library tags and suggest existing tags", async ({ page, request }) => {
  const email = address();
  await signUp(page, email);
  await verify(page, request, email);
  await addSnippet(page, "Existing tagged snippet", "A tag source");

  const work = page.getByRole("button", { name: "work", exact: true });
  const sample = page.getByRole("button", { name: "sample", exact: true });
  await work.click();
  await sample.click({ modifiers: ["Control"] });
  await addButton(page).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("button", { name: "Remove tag work" })).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Remove tag sample" })).toBeVisible();
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();

  await work.click();
  await addButton(page).click();
  await expect(dialog.getByRole("button", { name: "Remove tag sample" })).toHaveCount(0);
  const input = dialog.getByRole("combobox", { name: /Tags/ });
  await input.fill("sa");
  await expect(dialog.getByRole("option", { name: "sample", exact: true })).toBeVisible();
  await expect(dialog.getByRole("option", { name: "work", exact: true })).toHaveCount(0);
  await input.press("Escape");
  await expect(dialog).toBeVisible();
  await expect(input).toHaveAttribute("aria-expanded", "false");
  await input.press("ArrowDown");
  await input.press("Enter");
  await expect(dialog.getByRole("button", { name: "Remove tag sample" })).toBeVisible();
  await dialog.getByRole("button", { name: "Remove tag sample" }).click();
  await dialog.getByRole("option", { name: "sample", exact: true }).click();
  await expect(dialog.getByRole("button", { name: "Remove tag sample" })).toBeVisible();

  await dialog.getByLabel("Nickname").fill("Contextual draft");
  await dialog.getByLabel("Your Text").fill("Keeps the edited tags");
  await dialog.getByRole("button", { name: "Remove tag work" }).click();
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  await addButton(page).click();
  await expect(dialog.getByRole("button", { name: "Remove tag work" })).toHaveCount(0);
  await expect(dialog.getByRole("button", { name: "Remove tag sample" })).toBeVisible();
  await dialog.getByRole("button", { name: "Save Text" }).click();
  await expect(dialog).toBeHidden();
  await sample.click();
  await expect(card(page, "Contextual draft")).toBeVisible();
});
