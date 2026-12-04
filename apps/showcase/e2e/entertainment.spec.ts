// Entertainment Commission permit records: shown above the conditions when the search names an address or a street
// a record is at, never counted among the conditions, and never in the way when the file cannot be had. Runs
// against the built app (vite preview). Which searches find which records is tested without a browser
// (tools/conditions-search/tests/entertainment.test.mjs); this holds the page to it.

import { expect, test, type Page } from "@playwright/test";
import { hash } from "./helpers/parity";

const READY = '.cs[data-cs-state="ready"]';
const RECORDS = "**/data/entertainment.json";
const field = (page: Page) => page.locator('[data-cs-field="q"]');
const count = (page: Page) => page.locator("[data-cs-count-text]");
const cards = (page: Page) => page.locator("[data-cs-card]");
const panel = (page: Page) => page.locator("[data-cs-ent]");
const title = (page: Page) => page.locator("[data-cs-ent-title]");
const rows = (page: Page) => page.locator("[data-cs-ent-row]");

async function open(page: Page, path = "/search/", urlHash = ""): Promise<void> {
  await page.goto(`${path}${urlHash}`);
  await page.locator(READY).waitFor();
}

test.describe("an address", () => {
  test("shows the records on file there above the conditions, newest first, and leaves the count alone", async ({ page }) => {
    await open(page, "/search/", hash({ q: "1225 Folsom" }));
    await expect(panel(page)).toBeVisible();
    await expect(panel(page)).toHaveAttribute("data-cs-ent-kind", "address");
    await expect(page.getByRole("region", { name: "Entertainment Commission permit records" })).toBeVisible();
    await expect(title(page)).toHaveText("2 records at 1225 Folsom St");
    await expect(page.getByRole("heading", { level: 2, name: "2 records at 1225 Folsom St" })).toBeVisible();
    await expect(rows(page)).toHaveCount(2);
    const first = rows(page).nth(0);
    await expect(first).toContainText("DRIFTWOOD");
    await expect(first).toContainText("1225 FOLSOM ST");
    await expect(first.locator(".cs-ent__status")).toHaveText("Active");
    await expect(first).toContainText("Place of Entertainment");
    await expect(first.locator("time").nth(0)).toHaveAttribute("datetime", "2024-01-11");
    await expect(first).toContainText(/Submitted\s11 Jan 2024/);
    await expect(first).toContainText(/Issued\s1 Oct 2025, 629 days later/);
    const second = rows(page).nth(1);
    await expect(second.locator(".cs-ent__status")).toHaveText("Denied");
    await expect(second).toContainText(/Submitted\s16 May 2022/);
    await expect(second).not.toContainText("Issued");
    // the conditions are told of as before: no motion on the page is at this address
    await expect(count(page)).toHaveText("0 conditions from 0 of 352 motions");
    await expect(cards(page)).toHaveCount(0);
    await expect(page.locator("[data-cs-empty]")).toContainText("No condition matches “1225 Folsom”.");
    // the records come first on the page
    const [top, below] = await Promise.all([panel(page).boundingBox(), page.locator("[data-cs-results]").boundingBox()]);
    expect(top && below && top.y + top.height <= below.y + 1).toBe(true);
    // and are read out after the count
    await expect(page.locator("[data-cs-live]")).toHaveText(/^0 conditions from 0 of 352 motions\..*\. 2 Entertainment Commission permit records at 1225 Folsom St$/);
  });

  test("with a motion at the same address: the records above, the conditions and their count as before", async ({ page }) => {
    await open(page, "/search/", hash({ q: "noise" }));
    await expect(panel(page)).toBeHidden();
    await open(page, "/search/", hash({ q: "2351 Mission" }));
    await expect(title(page)).toHaveText("1 record at 2351 Mission St");
    await expect(rows(page)).toHaveCount(1);
    await expect(rows(page).first()).toContainText("CASEMENTS");
    await expect(count(page)).toHaveText("16 conditions from 1 of 352 motions");
    await expect(cards(page)).toHaveCount(16);
    await expect(page.locator("[data-cs-case]")).toBeVisible();
  });

  test("a record that lists active and inactive licences says which is which, and fits a phone", async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
    const page = await context.newPage();
    await open(page, "/search/", hash({ q: "401 6th St" }));
    await expect(rows(page)).toHaveCount(1);
    await expect(rows(page).first()).toContainText(
      "Place of Entertainment, Extended Hours Premises (active); Billiard or Pool Tables, Mechanical Amusement Device (inactive)",
    );
    await page.locator("[data-cs-ent-about] summary").click();
    for (const urlHash of [hash({ q: "401 6th St" }), hash({ q: "Mission St" }), hash({ q: "699 Avenue of the Palms" })]) {
      await open(page, "/search/", urlHash);
      await expect(panel(page)).toBeVisible();
      const o = await page.evaluate(() => ({
        scroll: document.documentElement.scrollWidth,
        client: document.documentElement.clientWidth,
        wide: [...document.querySelectorAll<HTMLElement>("[data-cs-ent] *")]
          .filter(el => el.getBoundingClientRect().right > document.documentElement.clientWidth + 0.5 && !el.closest(".vh"))
          .slice(0, 5)
          .map(el => el.className || el.tagName),
      }));
      expect(o.wide, `wider than the screen at ${urlHash}`).toEqual([]);
      expect(o.scroll).toBeLessThanOrEqual(o.client);
    }
    await context.close();
  });
});

test.describe("a street", () => {
  test("lists every record on it, the first six open and the rest behind one control", async ({ page }) => {
    await open(page, "/search/", hash({ q: "Valencia St" }));
    await expect(panel(page)).toHaveAttribute("data-cs-ent-kind", "street");
    await expect(title(page)).toHaveText("13 records on Valencia St");
    await expect(rows(page)).toHaveCount(13);
    await expect(page.locator("[data-cs-ent-list] > [data-cs-ent-row]")).toHaveCount(6);
    const rest = page.locator("[data-cs-ent-rest]");
    await expect(rest.locator("summary")).toHaveText("Show the other 7 records");
    await expect(rows(page).nth(12)).toBeHidden();
    await rest.locator("summary").click();
    await expect(rows(page).nth(12)).toBeVisible();
    // the street's motions are found as before
    await expect(count(page)).toHaveText("136 conditions from 12 of 352 motions");
  });
});

test.describe("typing", () => {
  test("the records follow the field: there for an address, gone for a word, and an open fold stays open", async ({ page }) => {
    await open(page);
    await expect(panel(page)).toBeHidden();
    await field(page).fill("1225 Folsom");
    await expect(title(page)).toHaveText("2 records at 1225 Folsom St");
    await page.locator("[data-cs-ent-about] summary").click();
    await expect(page.locator("[data-cs-ent-about]")).toHaveAttribute("open", "");
    // more words about the same address do not redraw the records
    await field(page).fill("1225 Folsom noise");
    await expect(title(page)).toHaveText("2 records at 1225 Folsom St");
    await expect(page.locator("[data-cs-ent-about]")).toHaveAttribute("open", "");
    for (const words of ["noise", "front door", "main entrance", "10 p.m.", "500 feet", "2023-005418CUA"]) {
      await field(page).fill(words);
      await expect(panel(page)).toBeHidden();
      await expect(rows(page)).toHaveCount(0);
    }
    await field(page).fill("906 Broadway");
    await expect(title(page)).toHaveText("1 record at 906 Broadway");
    await page.keyboard.press("Escape");
    await expect(panel(page)).toBeHidden();
  });

  test("the menus filter conditions only: the records stay", async ({ page }) => {
    await open(page, "/search/", hash({ q: "2351 Mission", category: "odor" }));
    await expect(title(page)).toHaveText("1 record at 2351 Mission St");
    await expect(count(page)).not.toHaveText("16 conditions from 1 of 352 motions");
  });
});

test.describe("about these records", () => {
  test("says where they come from, what they leave out and what every such permit requires", async ({ page }) => {
    await open(page, "/search/", hash({ q: "1225 Folsom" }));
    const about = page.locator("[data-cs-ent-about]");
    await expect(about.locator("p").first()).toBeHidden();
    await about.locator("summary").click();
    await expect(about).toContainText("response to a public-records request of 10 Nov 2026: 442 permit application records submitted 16 Jan 2019 to 20 Jul 2026.");
    await expect(about).toContainText("none for the 138 submitted earlier, and no date for a withdrawal or a denial.");
    await expect(about).toContainText("What every one of these permits requires");
    await expect(about.locator(".cs-ent__standard li")).toHaveCount(5);
    await expect(about.locator(".cs-ent__standard li").nth(2)).toHaveText("Follow the Commission's Good Neighbor Policy.");
    await expect(about).toContainText("A summary of the Commission's blank Place of Entertainment permit, not its wording.");
    await expect(about.getByRole("link", { name: "Coverage" })).toHaveAttribute("href", /coverage\/#entertainment$/);
  });

  test("the coverage page has the section the link opens", async ({ page }) => {
    await page.goto("/coverage/#entertainment");
    const section = page.locator("[data-coverage-entertainment]");
    await expect(section).toBeVisible();
    await expect(page.locator("h2#entertainment")).toHaveText("Entertainment Commission permit records");
    await expect(page.locator("h2#entertainment")).toBeInViewport();
    // the numbers are the records file's own
    await expect(section).toContainText("442 permit application records submitted 16 Jan 2019 to 20 Jul 2026");
    const table = section.locator("table");
    await expect(table.locator("tbody tr")).toHaveCount(7);
    await expect(table).toContainText("Withdrawn");
    await expect(table.locator("tbody tr").nth(5)).toContainText("442");
    await expect(table.locator("tbody tr").nth(5)).toContainText("409 addresses");
    await expect(table.locator("tbody tr").nth(6)).toContainText("266");
    await expect(section.locator("ol li")).toHaveCount(5);
    await expect(section).toContainText("How a record is found");
  });

  test("the coverage page without the records file shows the rest and no empty section", async ({ page }) => {
    await page.route(RECORDS, route => route.fulfill({ status: 404, body: "not found" }));
    await page.goto("/coverage/");
    await page.locator("[data-coverage-review] tbody tr").first().waitFor();
    await expect(page.locator("[data-coverage-entertainment]")).toBeHidden();
    await expect(page.getByRole("heading", { level: 2, name: "Reviewed list" })).toBeVisible();
  });
});

test.describe("the front page", () => {
  test("a link that carries an address opens on the search with its records", async ({ page }) => {
    await page.goto("/c/#q=1225+Folsom");
    await page.locator(READY).waitFor();
    await expect(title(page)).toHaveText("2 records at 1225 Folsom St");
    await expect(rows(page)).toHaveCount(2);
  });
});

test.describe("without the records", () => {
  test("a records file that cannot be had leaves the search as it was", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.route(RECORDS, route => route.fulfill({ status: 404, body: "not found" }));
    await open(page, "/search/", hash({ q: "1225 Folsom" }));
    await expect(count(page)).toHaveText("0 conditions from 0 of 352 motions");
    await expect(panel(page)).toBeHidden();
    await field(page).fill("noise");
    await expect(cards(page).first()).toBeVisible();
    await expect(panel(page)).toBeHidden();
    expect(errors).toEqual([]);
  });

  for (const body of ["{}", "null", "[]", '{"records":[]}', "not json"]) {
    test(`a file of another shape (${body}) is left out, and nothing throws`, async ({ page }) => {
      const problems: string[] = [];
      page.on("console", message => {
        if (message.type() === "error" || message.type() === "warning") problems.push(`${message.type()}: ${message.text()}`);
      });
      page.on("pageerror", error => problems.push(`pageerror: ${error.message}`));
      await page.route(RECORDS, route => route.fulfill({ status: 200, contentType: "application/json", body }));
      await open(page, "/search/", hash({ q: "1225 Folsom" }));
      await expect(panel(page)).toBeHidden();
      await field(page).fill("Valencia St");
      await expect(cards(page).first()).toBeVisible();
      await expect(panel(page)).toBeHidden();
      expect(problems).toEqual([]);
    });
  }

  test("records that arrive after the search is drawn are shown for the search already there", async ({ page }) => {
    let release: () => void = () => {};
    const gate = new Promise<void>(resolve => { release = resolve; });
    await page.route(RECORDS, async route => {
      await gate;
      await route.continue();
    });
    await open(page, "/search/", hash({ q: "1225 Folsom" }));
    await expect(count(page)).toHaveText("0 conditions from 0 of 352 motions");
    await expect(panel(page)).toBeHidden();
    release();
    await expect(title(page)).toHaveText("2 records at 1225 Folsom St");
    await expect(page.locator("[data-cs-live]")).toHaveText(/2 Entertainment Commission permit records at 1225 Folsom St$/);
  });
});
