/**
 * Take screenshots of the app in light and dark mode with Playwright.
 *
 *   SHOTS_PASSWORD=… NODE_PATH=frontend/node_modules \
 *     node dev/screenshots/shoot.cjs <shots.json> <outDir> [--only a,b] [--theme light]
 *
 * shots.json:
 * {
 *   "base": "http://localhost:5173",
 *   "viewport": { "width": 1440, "height": 900 },
 *   "login": { "email": "demo@resoflow.local", "password": "demo-password" },
 *   "vars": { "project": "/projects/<p>" },
 *   "page": "{project}/analysis/<a>",
 *   "shots": [
 *     { "name": "banner", "page": "{project}?tab=spectra", "tab": "Methods",
 *       "selector": "section[aria-label='Method checks']",
 *       "before": [{ "click": "button:has-text('Show 1 note')" }], "fullPage": false }
 *   ]
 * }
 * Each shot is taken as <name>-light.png and <name>-dark.png. SHOTS_PASSWORD replaces the
 * password of the file, so that none has to be written there. SHOTS_BROWSER is the path of a
 * Chromium to use instead of the one Playwright downloads.
 *
 * Shot: page, tab (title of a button), wait (ms before the first step), before (steps),
 *   selector (an element) or clip {x, y, width, height} or fullPage, viewport, signedOut, hide (selectors),
 *   busy (do not wait for the page to finish loading, for a page that follows a run).
 * Step: click, clickAt [x, y], hover, fill [selector, text], select [selector, value], press (key),
 *   wheel [x, y, amount], scroll (selector, to the top of the window), waitFor (selector), wait (ms after the step).
 *   "frame" (selector of an iframe) makes a step act inside that frame.
 */
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const option = (name) => {
  const i = process.argv.indexOf(`--${name}`);
  return i < 0 ? null : process.argv[i + 1].split(',');
};

/** True while a frame shows a spinner or says that it is loading. */
const isLoading = () => {
  const visible = (el) => el.checkVisibility() && el.getClientRects().length > 0;
  const text = /^(Loading|Computing|Calculating)\b/;
  return [...document.querySelectorAll('.animate-spin')].some(visible)
    || [...document.querySelectorAll('body *')].some((el) => el.childElementCount === 0
      && text.test(el.textContent.trim()) && visible(el));
};

/** Wait until the page and its frames have shown no sign of loading for a second. */
async function settle(page) {
  const end = Date.now() + 150000;
  for (let quiet = 0; quiet < 4;) {
    // A frame without scripts, such as the report, never answers.
    const loading = await Promise.all(page.frames().map((frame) => Promise.race([
      frame.evaluate(isLoading).catch(() => frame === page.mainFrame()),
      new Promise((resolve) => { setTimeout(resolve, 1000, false); }),
    ])));
    quiet = loading.includes(true) ? 0 : quiet + 1;
    if (Date.now() > end) throw new Error('still loading after 150 s');
    await page.waitForTimeout(250);
  }
}

async function runStep(page, step) {
  const root = step.frame ? page.frameLocator(step.frame) : page;
  const at = (selector) => root.locator(selector).first();
  if (step.waitFor) await at(step.waitFor).waitFor({ timeout: 30000 });
  if (step.click) await at(step.click).click({ timeout: 10000 });
  if (step.clickAt) await page.mouse.click(...step.clickAt);
  if (step.hover) await at(step.hover).hover();
  if (step.fill) await at(step.fill[0]).fill(step.fill[1]);
  if (step.select) await at(step.select[0]).selectOption(step.select[1]);
  if (step.wheel) {
    await page.mouse.move(step.wheel[0], step.wheel[1]);
    await page.mouse.wheel(0, step.wheel[2]);
  }
  if (step.press) await page.keyboard.press(step.press);
  if (step.scroll) await at(step.scroll).evaluate((el) => el.scrollIntoView({ block: 'start' }));
  await page.waitForTimeout(step.wait ?? 600);
}

async function takeShot(page, cfg, shot, file) {
  const fill = (text) => text.replace(/\{(\w+)\}/g, (all, key) => cfg.vars?.[key] ?? all);
  await page.setViewportSize(shot.viewport ?? cfg.viewport ?? { width: 1440, height: 900 });
  await page.goto(`${cfg.base}${fill(shot.page || cfg.page)}`, { waitUntil: 'load' });
  // Pages that follow a run never stop asking the server.
  await page.waitForLoadState('networkidle', { timeout: 2500 }).catch(() => {});
  if (shot.tab) await page.locator(`button[title='${shot.tab}']`).first().click();
  if (!shot.busy) await settle(page);
  await page.waitForTimeout(shot.wait ?? 2500); // debounced ChemEx resolution
  for (const step of shot.before || []) await runStep(page, step);
  if (!shot.busy) await settle(page);
  for (const selector of shot.hide || []) {
    await page.locator(selector).evaluateAll((els) => els.forEach((el) => { el.style.visibility = 'hidden'; }));
  }
  if (shot.selector) {
    const loc = page.locator(shot.selector).first();
    await loc.scrollIntoViewIfNeeded();
    await loc.screenshot({ path: file });
  } else {
    await page.screenshot({ path: file, fullPage: !!shot.fullPage, clip: shot.clip });
  }
}

async function main() {
  const [cfgPath, outDir] = process.argv.slice(2);
  const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
  const only = option('only');
  const shots = cfg.shots.filter((shot) => !only || only.includes(shot.name));
  fs.mkdirSync(outDir, { recursive: true });

  const password = process.env.SHOTS_PASSWORD || cfg.login.password;
  const form = new URLSearchParams({ username: cfg.login.email, password });
  const res = await fetch(`${cfg.base}/auth/login`, { method: 'POST', body: form });
  if (!res.ok) throw new Error(`login failed: ${res.status} ${await res.text()}`);
  const { access_token: token } = await res.json();

  // Software WebGL, for the 3D views on a machine without a display.
  const browser = await chromium.launch({ executablePath: process.env.SHOTS_BROWSER || undefined, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const failed = [];
  const newContext = async (theme, signedOut) => {
    const context = await browser.newContext({ deviceScaleFactor: 1, colorScheme: theme });
    await context.addInitScript(([t, th]) => {
      if (t) localStorage.setItem('token', t);
      localStorage.setItem('theme-choice', th);
    }, [signedOut ? null : token, theme]);
    return context;
  };
  // Two shots at a time in each theme.
  const work = async (theme, queue) => {
    for (let shot = queue.shift(); shot; shot = queue.shift()) {
      const context = await newContext(theme, shot.signedOut);
      const file = path.join(outDir, `${shot.name}-${theme}.png`);
      try {
        await takeShot(await context.newPage(), cfg, shot, file);
        console.log(file);
      } catch (err) {
        failed.push(`${shot.name}-${theme}: ${String(err.message).split('\n')[0]}`);
      }
      await context.close();
    }
  };
  try {
    await Promise.all((option('theme') ?? ['light', 'dark']).flatMap((theme) => {
      const queue = [...shots];
      return [work(theme, queue), work(theme, queue)];
    }));
  } finally {
    await browser.close();
  }
  if (failed.length) throw new Error(`failed:\n${failed.join('\n')}`);
}

main().catch(err => {
  console.error(err.message);
  process.exit(1);
});
