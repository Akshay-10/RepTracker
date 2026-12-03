import { test, expect, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import pg from "pg";
import { shiftDate, trackingDate } from "../lib/tracking";

const fixture = process.env.REPFORGE_E2E_FIXTURE === "1";
const db = new pg.Client({ connectionString: process.env.SUPABASE_DB_URL, ssl: { rejectUnauthorized: false }, connectionTimeoutMillis: 10_000 });
const userId = randomUUID();
const email = fixture ? "tracker-fixture@example.com" : `repforge.browserqa.${userId}@example.com`;
const password = `${randomUUID()}!Aa9`;
let connected = false;

test.beforeAll(async () => {
  if (fixture) return;
  await db.connect();
  connected = true;
  await db.query("insert into auth.users(id,instance_id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at,confirmation_token,recovery_token,email_change_token_new,email_change) values($1,'00000000-0000-0000-0000-000000000000','authenticated','authenticated',$2,extensions.crypt($3,extensions.gen_salt('bf')),now(),'{\"provider\":\"email\",\"providers\":[\"email\"]}','{\"name\":\"Tracker QA\"}',now(),now(),'','','','')", [userId, email, password]);
  await db.query("insert into auth.identities(provider_id,user_id,identity_data,provider,last_sign_in_at,created_at,updated_at) values($1::uuid::text,$1::uuid,$2,'email',now(),now(),now())", [userId, JSON.stringify({ sub: userId, email, email_verified: true })]);
});

test.afterAll(async () => {
  if (!connected) return;
  await db.query("delete from auth.users where id=$1 and email=$2", [userId, email]);
  await db.end();
});

async function signIn(page: Page) {
  await page.goto("/login");
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Enter RepForge" }).click();
  await expect(page.getByRole("heading", { name: "Training tracker" })).toBeVisible({ timeout: 15_000 });
}

test("weekly workouts swap actual exercises, save offline drafts, and open fresh after finishing", async ({ page, context }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await signIn(page);
  const tracker = page.getByRole("navigation", { name: "Tracking sections" });
  await expect(tracker.getByRole("link")).toHaveCount(2);
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/tracking$/);
  const calendar = page.getByRole("group", { name: "Choose workout day" });
  await expect(calendar.getByRole("button")).toHaveCount(7);
  await expect(page.getByText("Biceps 3 days", { exact: true })).toBeVisible();
  await expect(page.getByText("Chest 2 days", { exact: true })).toBeVisible();
  await expect(page.getByText("Legs 1 day", { exact: true })).toBeVisible();
  for (const day of ["Monday, Push Strength + Biceps", "Tuesday, Light Shoulders & Core", "Wednesday, Pull Strength", "Thursday, Push Volume", "Friday, Pull Volume", "Saturday, Legs"]) {
    await calendar.getByRole("button", { name: day, exact: true }).click();
    await expect(page.locator(".track-core-exercise")).toHaveCount(1);
  }
  await expect(page.locator(".track-movement-name").getByText("Hack Squat", { exact: true })).toBeVisible();
  await expect(page.locator(".track-movement-name").getByText("Romanian Deadlift", { exact: true })).toBeVisible();
  await calendar.getByRole("button", { name: "Tuesday, Light Shoulders & Core", exact: true }).click();
  await expect(page.locator(".track-movement-name strong")).toHaveText(["Wall Slide", "Band External Rotation", "Scapular Push-Up", "Dead Bug"]);
  await expect(page.locator(".track-movement-name").filter({ hasText: "Band External Rotation" })).toContainText("Per side");
  await page.getByRole("combobox", { name: "Swap Band External Rotation" }).selectOption({ label: "Side-Lying Dumbbell External Rotation · Dumbbell" });
  await expect(page.locator(".track-movement-name").getByText("Side-Lying Dumbbell External Rotation", { exact: true })).toBeVisible();
  await calendar.getByRole("button", { name: "Monday, Push Strength + Biceps", exact: true }).click();
  await expect(page.locator(".track-movement-name").getByText("Cable Curl", { exact: true })).toBeVisible();
  await calendar.getByRole("button", { name: "Sunday, Rest day", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Rest day", exact: true })).toBeVisible();
  await expect(page.locator(".track-movements li")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Start workout" })).toHaveCount(0);
  await calendar.getByRole("button", { name: "Monday, Push Strength + Biceps", exact: true }).click();
  const swap = page.getByRole("combobox", { name: "Swap Barbell Bench Press" });
  await swap.selectOption({ label: "Flat Dumbbell Press · Dumbbells" });
  await expect(page.locator(".track-movement-name").getByText("Flat Dumbbell Press", { exact: true })).toBeVisible();
  const routeRequests: string[] = [];
  page.on("request", (request) => {
    if (request.isNavigationRequest() || request.headers().rsc) routeRequests.push(new URL(request.url()).pathname);
  });
  await page.getByRole("button", { name: "Start workout" }).click();
  await expect(page.getByText("Ready to log", { exact: true })).toBeVisible();
  expect(routeRequests).toEqual([]);
  await page.getByRole("button", { name: /Seated Dumbbell Shoulder Press.*reps/ }).click();
  await page.getByRole("button", { name: "Complete Seated Dumbbell Shoulder Press set 1", exact: true }).click();
  await page.getByRole("button", { name: /Flat Dumbbell Press.*reps/ }).click();
  await page.getByRole("group", { name: "Flat Dumbbell Press unit" }).getByRole("button", { name: "lb", exact: true }).click();
  await page.getByLabel("Flat Dumbbell Press set 1 weight in lb", { exact: true }).fill("45");
  await expect(page.getByText("All changes saved", { exact: true })).toBeVisible();
  const sessionSwap = page.getByRole("combobox", { name: "Swap Flat Dumbbell Press", exact: true });
  await sessionSwap.selectOption({ label: "Machine Chest Press · Machine" });
  const load = page.getByLabel("Machine Chest Press set 1 weight in lb", { exact: true });
  await expect(load).toHaveValue("0");
  await expect(page.getByRole("progressbar", { name: "Completed sets" })).toHaveAttribute("value", "1");
  await load.fill("27.5");
  await page.getByLabel("Machine Chest Press set 1 reps", { exact: true }).fill("8");
  await page.getByRole("button", { name: "Complete Machine Chest Press set 1", exact: true }).click();
  await expect(page.getByRole("combobox", { name: "Swap Machine Chest Press", exact: true })).toHaveCount(0);
  await expect(page.getByText("All changes saved", { exact: true })).toBeVisible();
  await page.reload();
  await expect(load).toHaveValue("27.5");
  await expect(page.getByRole("button", { name: "Uncheck Machine Chest Press set 1", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("progressbar", { name: "Completed sets" })).toHaveAttribute("value", "2");
  await context.setOffline(true);
  await load.fill("31.25");
  await expect(page.getByText("Sync pending", { exact: true })).toBeVisible();
  await context.setOffline(false);
  await expect(page.getByText("All changes saved", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Finish workout" }).click();
  await page.getByRole("button", { name: "Save & finish" }).click();
  await expect(page.getByText("Workout saved.", { exact: true })).toBeVisible();
  await page.screenshot({ path: "test-results/tracker-desktop.png", fullPage: true });
  await page.getByRole("button", { name: "Start workout" }).click();
  await expect(page.getByRole("button", { name: "Complete Barbell Bench Press set 1", exact: true })).toHaveAttribute("aria-pressed", "false");
  await expect(page.getByText("Workout saved.", { exact: true })).toHaveCount(0);
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await expect(page.getByLabel("Barbell Bench Press set 1 reps", { exact: true })).toBeVisible();
    await page.screenshot({ path: `test-results/tracker-workout-${width}.png`, fullPage: true });
  }
  expect(errors).toEqual([]);
});

test("weight tracker saves a dated decimal, edits the same row, backdates, and retries a failed save", async ({ page }) => {
  await signIn(page);
  const tracker = page.getByRole("region", { name: "Weight tracker" });
  const log = tracker.getByRole("button", { name: "Log weight" });
  const today = trackingDate();
  await log.click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByLabel("Date")).toHaveValue(today);
  await dialog.getByLabel("Body weight (kg)").fill("80.25");
  await page.route("**/rest/v1/rpc/log_body_weight", (route) => route.abort("internetdisconnected"), { times: 1 });
  await dialog.getByRole("button", { name: "Save weight" }).click();
  await expect(dialog.getByRole("alert")).toContainText("couldn’t be saved");
  await expect(dialog.getByLabel("Body weight (kg)")).toHaveValue("80.25");
  await dialog.getByRole("button", { name: "Save weight" }).click();
  await expect(tracker.getByRole("status")).toHaveText("Weigh-in saved.");
  await expect(tracker.locator("li")).toHaveCount(1);
  await tracker.getByRole("button", { name: /^Edit weight for/ }).click();
  await dialog.getByLabel("Body weight (kg)").fill("79.75");
  await dialog.getByRole("button", { name: "Save weight" }).click();
  await expect(tracker.getByRole("status")).toHaveText("Weigh-in updated.");
  await expect(tracker.locator("li")).toHaveCount(1);
  await tracker.getByRole("button", { name: "lb", exact: true }).click();
  await log.click();
  await dialog.getByLabel("Date").fill(shiftDate(today, -1));
  await dialog.getByLabel("Body weight (lb)").fill("180.50");
  await dialog.getByRole("button", { name: "Save weight" }).click();
  await expect(tracker.getByRole("img", { name: /^Weight trend from/ })).toBeVisible();
  await expect(tracker.locator("li")).toHaveCount(2);
  await page.reload();
  await expect(tracker.getByRole("button", { name: "lb", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(tracker.locator("li").first()).toContainText("175.82 lb");
  await expect(tracker.locator("li").last()).toContainText("180.5 lb");
  await page.screenshot({ path: "test-results/tracker-weight.png", fullPage: true });
  await page.setViewportSize({ width: 320, height: 844 });
  await tracker.getByRole("button", { name: "Log weight" }).click();
  await expect(dialog).toBeVisible();
  expect(await dialog.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
  await page.screenshot({ path: "test-results/tracker-weight-320.png" });
});
