/**
 * Front-end verification of the full chat flow with the MOCK provider.
 * Records verification/flow.webm. Usage: BASE_URL=http://localhost:3100 node scripts/verify-flow.cjs
 * Uses the pre-installed Playwright (global), no install step.
 */
const { chromium } = require("playwright");
const fs = require("fs");
const path = require("path");

const BASE = process.env.BASE_URL || "http://localhost:3100";
const OUT = path.join(__dirname, "..", "verification");
const FIX = path.join(__dirname, "..", "tests", "fixtures");
const results = [];
const check = (name, ok, note = "") => { results.push({ name, ok, note }); console.log(`${ok ? "PASS" : "FAIL"}  ${name}${note ? ` — ${note}` : ""}`); };

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const vidDir = path.join(OUT, "raw");
  fs.rmSync(vidDir, { recursive: true, force: true });
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1180, height: 820 }, recordVideo: { dir: vidDir, size: { width: 1180, height: 820 } } });
  const page = await ctx.newPage();
  page.setDefaultTimeout(30_000);
  const pause = (ms = 900) => page.waitForTimeout(ms);
  const shot = (n) => page.screenshot({ path: path.join(OUT, `${n}.png`) });
  const lastCoach = () => page.locator('[data-testid="coach-text"]').last().innerText();
  const waitIdle = async () => { await page.waitForSelector('[data-testid="typing"]', { state: "detached", timeout: 60_000 }).catch(() => {}); await pause(600); };
  const say = async (t) => {
    await page.fill('[data-testid="composer"]', "");
    await page.type('[data-testid="composer"]', t, { delay: 25 });
    await pause(300);
    await page.click('[data-testid="send"]');
    await pause(400);
    await waitIdle();
  };
  const choose = async (label) => { await page.locator('[data-testid="choices"] button', { hasText: label }).last().click(); await pause(400); await waitIdle(); };

  try {
    // 1. Sign in with an invite code (magic link; test mode shows the link instead of emailing it)
    await page.goto(`${BASE}/login`);
    await pause();
    await page.fill('input[name="email"]', `parent+${Date.now()}@example.com`);
    await page.type('input[name="code"]', "PAGEANT-TEST", { delay: 40 });
    await pause(500);
    await page.click("text=Email me a sign-in link");
    await page.waitForSelector('[data-testid="dev-magic-link"]');
    await pause(1200);
    await page.click('[data-testid="dev-magic-link"]');
    await page.waitForURL(`${BASE}/`);
    check("Sign in with invite code", true);

    // 2. Coach greets
    await page.waitForSelector('[data-testid="coach-text"]');
    await waitIdle();
    check("Coach greets", /PageantCoach/i.test(await lastCoach()), (await lastCoach()).slice(0, 80));
    await pause(1500);

    // 3. My child
    await choose("For my child");
    await say("Her name is Ava and she's 12");
    // 4. Guardian consent
    await page.waitForSelector('[data-testid="consent-form"]');
    check("Guardian consent form shown for a minor", true);
    await pause(1200);
    await page.check('[data-testid="consent-checkbox"]');
    await pause(400);
    await page.check('[data-testid="confirm-checkbox"]');
    await pause(600);
    await page.click('[data-testid="consent-submit"]');
    await waitIdle();
    await shot("01-consent");

    // 5. Upload 3 photos
    await page.waitForSelector('[data-testid="upload-photo"]');
    await page.setInputFiles('[data-testid="file-photo"]', ["photo1.jpg", "photo2.jpg", "photo3.jpg"].map((f) => path.join(FIX, f)));
    await pause(700);
    await page.click('[data-testid="upload-submit-photo"]');
    await waitIdle();
    await page.waitForSelector('[data-testid="image-face_lock"]');
    check("3 photos uploaded → face lock shown", (await page.locator('[data-testid="upload-thumbs"] img').count()) >= 3);
    await pause(1500);
    await say("skip");

    // 6a. Swimwear for a minor at the API level (upload with category swimwear)
    await page.waitForSelector('[data-testid="upload-dress"]');
    await page.setInputFiles('[data-testid="file-dress"]', [path.join(FIX, "swimsuit.jpg")]);
    await page.selectOption('[data-testid="dress-category"]', "swimwear");
    await pause(900);
    await page.click('[data-testid="upload-submit-dress"]');
    await page.waitForSelector('[data-testid="upload-error"]');
    const upErr = await page.locator('[data-testid="upload-error"]').innerText();
    check("Swimwear for a minor blocked at the API (upload)", /under 18/i.test(upErr), upErr);
    await shot("02-swimwear-blocked-upload");
    await pause(1800);

    // 6b. Upload 2 dresses
    await page.setInputFiles('[data-testid="file-dress"]', ["dress1.jpg", "dress2.jpg"].map((f) => path.join(FIX, f)));
    await page.selectOption('[data-testid="dress-category"]', "evening_gown");
    await pause(800);
    await page.click('[data-testid="upload-submit-dress"]');
    await waitIdle();
    check("2 dresses uploaded", (await page.locator('[data-testid="upload-thumbs"]').last().locator("img").count()) === 2);

    // 7. Change request → can_do_with_limits
    await say("Make it red with a longer train");
    const limits = await page.locator('[data-testid="verdict-can_do_with_limits"]').count();
    check("'make it red with a longer train' → can_do_with_limits", limits > 0, (await lastCoach()).slice(0, 140));
    await shot("03-change-request");
    await pause(1800);

    // 8. Twirl → not_yet with half-turn offer
    await say("Can she twirl?");
    const t = (await page.locator('[data-testid="coach-text"]').allInnerTexts()).filter((x) => /not yet/i.test(x)).pop() ?? "";
    check("'can she twirl?' → not_yet with half-turn offer", (await page.locator('[data-testid="verdict-not_yet"]').count()) > 0 && /half turn/i.test(t), t.slice(0, 160));
    await pause(1800);

    // 8b. Swimwear at the coach level
    await say("Can she wear a swimsuit for the swimwear round?");
    const swimT = (await page.locator('[data-testid="coach-text"]').allInnerTexts()).filter((x) => /under 18/i.test(x)).pop() ?? "";
    check("Swimwear for a minor blocked by the coach", (await page.locator('[data-testid="notice"]').count()) > 0, swimT.slice(0, 120));
    await shot("04-swimwear-coach");
    await pause(1800);

    // 9. Venue + try-on stills
    await choose("Default stage");
    await page.waitForSelector('[data-testid="image-still"]');
    await waitIdle();
    check("Try-on stills shown", (await page.locator('[data-testid="image-still"]').count()) === 2);
    await shot("05-stills");
    await pause(2500);

    // 10. Pick one → character sheet
    await say("The first one");
    await page.waitForSelector('[data-testid="image-character_sheet"]');
    check("Look picked → character sheet", true);
    await pause(1800);

    // 11. Sound choice: crowd + emcee
    await choose("Crowd + emcee");
    await say("7");
    await say("Springfield");
    await page.waitForSelector('[data-testid="quote"]');
    const q = await lastCoach();
    check("Sound 'crowd + emcee' set and cost quoted in plain words", /credits/i.test(q) && /Shall I go ahead/i.test(q), q.slice(0, 200));
    await shot("06-quote");
    await pause(2500);

    // 12. Yes → render job → review → video in chat
    await choose("Yes, go ahead");
    await page.waitForSelector('[data-testid="job-card"]');
    check("Render job started after yes", true);
    await page.waitForSelector('[data-testid="video"]', { timeout: 180_000 });
    await pause(800);
    await page.locator('[data-testid="video"]').last().scrollIntoViewIfNeeded();
    const reviewItems = await page.locator('[data-testid="review"] li').count();
    check("Render reviewed (7 objectives) and video shown in chat", reviewItems === 7, `${reviewItems} review items`);
    await page.evaluate(() => { const v = document.querySelector('[data-testid="video"] video'); if (v) { v.muted = true; v.play(); } });
    await pause(6000);
    await shot("07-video");
  } catch (e) {
    check("Flow completed without error", false, String(e.message).slice(0, 300));
    await shot("error").catch(() => {});
  } finally {
    const video = page.video();
    await ctx.close();
    await browser.close();
    if (video) fs.renameSync(await video.path(), path.join(OUT, "flow.webm"));
    fs.rmSync(vidDir, { recursive: true, force: true });
    fs.writeFileSync(path.join(OUT, "results.json"), JSON.stringify(results, null, 2));
    const failed = results.filter((r) => !r.ok).length;
    console.log(`\n${results.length - failed}/${results.length} checks passed. Video: verification/flow.webm`);
    process.exit(failed ? 1 : 0);
  }
})();
