#!/usr/bin/env node
// Real-browser run of the web UI against the real server, which serves the UI itself (server/src/index.js).
//
//   npm run build            (once; the server serves web/dist)
//   npm run e2e              starts the server on E2E_PORT (default 6570), drives it, stops it
//   E2E_SHOTS=/some/dir      where screenshots go (default .data/e2e-screenshots, git-ignored)
//
// Uses the Chromium the installed Playwright resolves (`npx playwright install chromium` if missing). The run makes no
// request to any other origin; that is one of the checks.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

// Waits are generous because the machine is shared; override with KS_E2E_WAIT_MS if a loaded machine still times out.
const WAIT_MS = Number(process.env.KS_E2E_WAIT_MS) > 0 ? Number(process.env.KS_E2E_WAIT_MS) : 60000;
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const shots = process.env.E2E_SHOTS || path.join(root, '.data', 'e2e-screenshots');
const sleep = (ms) => new Promise((r) => { setTimeout(r, ms); });
// Theme moved from a <select> into the header: View menu, or the Menu sheet on a phone. Open, pick, close.
async function setTheme(page, value) {
  const wide = await page.getByTestId('view-menu').isVisible();
  const opener = page.getByTestId(wide ? 'view-menu' : 'menu-button');
  await opener.click();
  await page.getByTestId(`${wide ? 'view' : 'sheet'}-theme-${value}`).click();
  await opener.click();
}
let failures = 0;
const check = (ok, what) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}`); if (!ok) failures += 1; };

const port = Number(process.env.E2E_PORT) || 6570;
if (port < 6550 || port > 6599) { console.error('E2E_PORT must be inside 6550-6599'); process.exit(2); }
const base = `http://127.0.0.1:${port}`;
if (!fs.existsSync(path.join(root, 'web', 'dist', 'index.html'))) { console.error('Run `npm run build` first.'); process.exit(2); }
const env = { ...process.env, KILL_SWITCH_PORT: String(port) };
delete env.KILL_SWITCH_BIND;
const server = spawn(process.execPath, ['server/src/index.js'], { cwd: root, env, stdio: 'inherit' });
let up = false;
for (let i = 0; i < 60 && !up; i++) { try { up = (await fetch(`${base}/api/health`)).ok; } catch { await sleep(250); } }
if (!up) { server.kill(); console.error('server did not start'); process.exit(2); }
fs.mkdirSync(shots, { recursive: true });
// The API call from the test itself carries the browser's workspace cookie, so it reads the same workspace the page shows.
let jar = null;
const api = async (p, init) => {
  const cookie = jar ? (await jar.cookies(base)).map((c) => `${c.name}=${c.value}`).join('; ') : '';
  return (await fetch(`${base}${p}`, { ...init, headers: { ...(cookie ? { cookie } : {}), ...(init?.headers || {}) } })).json();
};

const browser = await chromium.launch({ executablePath: process.env.E2E_CHROMIUM || undefined });
try {
  const ctx = await browser.newContext({ viewport: { width: 1360, height: 900 }, colorScheme: 'light' });
  const page = await ctx.newPage();
  jar = ctx;
  const external = []; const errors = [];
  page.on('request', (r) => { if (!r.url().startsWith(base) && !/^(data|blob):/.test(r.url())) external.push(r.url()); });
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errors.push(`${m.type()}: ${m.text()}`); });
  const shot = (name) => page.screenshot({ path: path.join(shots, `${name}.png`), fullPage: true });
  const active = () => page.evaluate(() => `${document.activeElement?.tagName}|${document.activeElement?.getAttribute('aria-label') || document.activeElement?.textContent?.trim().slice(0, 40)}`);
  const statusText = () => page.getByTestId('run-status').innerText();
  const tab = (name) => page.locator('.top-menu__row').getByRole('tab', { name, exact: true });
  const graphTransform = () => page.locator('.react-flow__viewport').evaluate((node) => node.style.transform);
  const progress = () => page.getByTestId('progress').innerText();
  const waitStatus = (re) => page.waitForFunction((s) => new RegExp(s).test(document.querySelector('[data-testid="run-status"]').textContent), re.source, { timeout: WAIT_MS });
  const pill = (agent) => page.locator(`[data-testid="switch-${agent}"] .pill`).innerText();
  const pick = (id) => page.selectOption('[data-testid="scenario-select"]', id);
  const reset = async () => {
    const button = page.getByRole('button', { name: 'Reset', exact: true });
    if (!(await button.isVisible())) await page.getByTestId('menu-button').click(); // phone: Reset is in the Menu sheet
    await button.click(); await waitStatus(/Everything reset/);
  };

  await page.goto(`${base}/`);
  await page.getByTestId('mode-badge').waitFor();
  // The page opens on the Real-or-mock modal: it says MOCK; close it before clicking through the page, and it must not come back after a reload in the same session.
  const modal = page.getByTestId('mode-modal');
  await modal.waitFor();
  check((await modal.getAttribute('data-mode')) === 'mock' && /MOCK/.test(await modal.innerText()) && /every number is invented/.test(await modal.innerText()), 'the modal says MOCK and that every number is invented');
  check((await page.locator('[data-testid="hosted-banner"], .hosted-banner').count()) === 0, 'there is no simulation banner');
  await page.getByTestId('mode-modal-ok').click();
  check((await modal.count()) === 0, 'Got it closes the modal');
  await Promise.all([page.waitForResponse((r) => r.url().endsWith('/api/info')), page.waitForResponse((r) => r.url().endsWith('/api/state')), page.reload()]); // the modal waits for both answers
  await page.getByTestId('mode-badge').waitFor();
  check((await modal.count()) === 0, 'the modal does not come back after a reload in the same session');
  await page.getByTestId('gauges-agent-alpha').waitFor();
  check((await page.getByTestId('mode-badge').innerText()).includes('DEMO'), 'header shows the DEMO badge');
  check((await page.getByText('MODEL, UNVERIFIED').count()) > 0, 'MODEL / UNVERIFIED badges are shown where product behaviour is described');
  const csp = (await (await fetch(`${base}/`)).headers.get('content-security-policy')) || '';
  check(/script-src 'self'/.test(csp) && /connect-src 'self'/.test(csp) && !/unsafe-eval/.test(csp), 'the page is served with a same-origin CSP');
  check((await page.locator('.react-flow__node').count()) === 8, 'the diagram shows eight boxes');
  await page.goto(`${base}/#diagram`);
  check(await tab('Diagram').getAttribute('aria-selected') === 'true', 'the Diagram deep link selects its destination on load');
  await page.getByLabel('Inspect another node').waitFor();
  await tab('Run').click(); await page.getByTestId('gauges-agent-alpha').waitFor();

  // Keyboard only: skip link, then Tab to Run and press Enter on the default scenario.
  await page.evaluate(() => { document.activeElement?.blur(); document.body.tabIndex = -1; document.body.focus(); document.body.removeAttribute('tabindex'); });
  await page.keyboard.press('Tab');
  check((await active()).includes('Skip to content'), 'first Tab stop is the skip link');
  const runTab = page.getByTestId('top-menu').getByRole('tab', { name: 'Run', exact: true });
  await runTab.focus();
  await page.keyboard.press('ArrowRight');
  check((await active()).endsWith('|Diagram'), 'ArrowRight moves from Run to the Diagram tab');
  await page.keyboard.press('Enter');
  check((await page.getByRole('tab', { name: 'Diagram', exact: true }).getAttribute('aria-selected')) === 'true', 'Enter activates the focused Diagram tab');
  await page.keyboard.press('ArrowLeft');
  check((await active()).endsWith('|Run'), 'ArrowLeft returns to the Run tab');
  await page.keyboard.press('Enter');
  let reached = false;
  for (let i = 0; i < 20 && !reached; i++) { await page.keyboard.press('Tab'); reached = await page.getByRole('button', { name: 'Run', exact: true }).evaluate((node) => node === document.activeElement); }
  check(reached, 'Tab reaches the Run button, not the Run tab');
  check(await page.getByRole('tabpanel', { name: 'Run', exact: true }).getAttribute('id') === 'panel-run', 'the Run tab controls its named panel');
  await page.keyboard.press('Enter');
  await waitStatus(/Ran "Normal agent"/);
  check(/Reached the expected end state/.test(await statusText()), `keyboard Run: "${await statusText()}"`);
  check((await page.getByTestId('run-status').getAttribute('aria-live')) === 'polite', 'run status region is aria-live');

  // Keyboard only: Tab on to the Kill button of agent alpha and press Enter. Normal run leaves alpha armed.
  let onKill = false;
  for (let i = 0; i < 90 && !onKill; i++) { await page.keyboard.press('Tab'); onKill = (await active()).endsWith('|Kill agent-alpha'); }
  check(onKill, 'Tab reaches the Kill button for alpha');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => /Killed/.test(document.querySelector('[data-testid="switch-agent-alpha"] .pill').textContent));
  check(/Killed/.test(await pill('agent-alpha')), 'keyboard Kill: alpha is Killed');
  check((await page.getByTestId('stop-alert').getAttribute('role')) === 'alert' && /agent-alpha killed by on-call-operator/.test(await page.getByTestId('stop-alert').innerText()), 'the kill is announced in an alert region');
  check(/armed|Armed/.test(await pill('agent-beta')), 'blast radius: beta is still armed');
  check(/alpha stopped; beta keeps working/.test(await page.getByTestId('blast-verdict').innerText()), 'blast-radius verdict names the one stopped agent');

  // Unrevoke needs a confirm step and is audited.
  const sw = page.getByTestId('switch-agent-alpha');
  await sw.getByRole('button', { name: 'Unrevoke' }).click();
  check((await sw.getByRole('alertdialog').count()) === 1, 'Unrevoke asks for confirmation first');
  check(/Killed/.test(await pill('agent-alpha')), 'still killed before the confirm');
  await sw.getByRole('button', { name: 'Cancel' }).click();
  check(/Killed/.test(await pill('agent-alpha')), 'Cancel changes nothing');
  await sw.getByRole('button', { name: 'Unrevoke' }).click();
  await sw.getByRole('button', { name: 'Confirm unrevoke' }).click();
  await page.waitForFunction(() => /Reset/.test(document.querySelector('[data-testid="switch-agent-alpha"] .pill').textContent));
  check(/Reset/.test(await pill('agent-alpha')), 'after the confirm alpha is Reset');
  await page.getByRole('button', { name: 'Verify chain' }).click();
  await page.waitForFunction(() => /Chain intact/.test(document.querySelector('[data-testid="verify-result"]').textContent));
  check((await page.locator('[data-testid="audit-list"] li[data-type="unrevoke"]').count()) >= 1, 'the unrevoke is in the audit trail');
  check(/Chain intact/.test(await page.getByTestId('verify-result').innerText()), 'Verify reports an intact chain');

  // Every scenario, run from the UI.
  const ids = await page.$$eval('[data-testid="scenario-select"] option', (o) => o.map((x) => x.value));
  check(ids.length === 9, `nine scenarios are offered (${ids.length})`);
  for (const id of ids) {
    await reset();
    await pick(id);
    await page.getByRole('button', { name: 'Run', exact: true }).click();
    await waitStatus(/^Ran /);
    const sum = await page.getByTestId('expect-summary').innerText();
    check(/Expected end state reached/.test(sum), `scenario ${id}: ${sum}`);
    if (id === 'rate-loop') { check(/Tripped/.test(await pill('agent-alpha')), 'rate-loop: alpha Tripped'); await shot('rate-loop-light'); }
    if (id === 'cost-expensive') check(/cost cap/.test(await pill('agent-alpha')), 'cost-expensive: tripped by the cost cap');
    if (id === 'manual-kill') { check(/Killed/.test(await pill('agent-alpha')), 'manual-kill: alpha Killed'); check(/500 ms/.test(await page.getByTestId('gap-summary').innerText()), 'manual-kill: gap of 500 ms drawn'); }
    if (id === 'stale-token-gap') {
      check(/20 s[\s\S]*3 calls got through/.test(await page.getByTestId('gap-summary').innerText()), 'stale-token-gap: 20 s gap, 3 calls leaked');
      check((await page.locator('[data-testid="tokens"] li.revoked').count()) >= 1, 'stale-token-gap: a revoked token is marked in the token list');
      await shot('stale-token-gap-light');
    }
    if (id === 'blast-radius') { check(/Killed/.test(await pill('agent-alpha')) && /Armed/.test(await pill('agent-beta')), 'blast-radius: alpha Killed, beta Armed'); await shot('blast-radius-light'); }
    if (id === 'in-flight') check(/AFTER the stop/.test(await page.getByTestId('feed').innerText()), 'in-flight: the call that finished after the stop is shown');
  }

  // Step, then Simulate with a kill pulled part-way.
  await reset();
  await pick('normal');
  await page.getByRole('button', { name: 'Step', exact: true }).click();
  await page.waitForFunction(() => /step 1 of 6/.test(document.querySelector('[data-testid="progress"]')?.textContent || ''));
  check(/step 1 of 6/.test(await progress()), 'Step performs one action');
  await page.getByLabel('Speed').selectOption('4');
  await page.getByRole('button', { name: 'Simulate' }).click();
  await page.waitForFunction(() => /step [3-5] of 6/.test(document.querySelector('[data-testid="progress"]')?.textContent || ''));
  await page.getByRole('button', { name: 'Kill agent-alpha' }).click();
  await page.waitForFunction(() => /finished/.test(document.querySelector('[data-testid="progress"]')?.textContent || ''), null, { timeout: WAIT_MS });
  check(/Killed/.test(await pill('agent-alpha')), 'kill pulled during Simulate: alpha Killed');
  check((await page.locator('[data-testid="feed"] li.call_denied').count()) >= 1, 'the calls after the kill are refused in the live feed');
  check(/you intervened/.test(await page.getByTestId('expect-summary').innerText()), 'the end-state check says the operator intervened');
  await shot('manual-kill-simulate-light');

  // Global kill and unrevoke.
  await reset();
  await page.getByRole('button', { name: 'Kill ALL agents' }).click();
  await page.waitForFunction(() => /ALL AGENTS/.test(document.querySelector('[data-testid="feed"]')?.textContent || ''));
  check(/global switch is on/.test(await page.getByTestId('blast-verdict').innerText()), 'global kill: the wide blast radius is explained');
  await page.getByRole('button', { name: 'Unrevoke all' }).click();
  await page.getByTestId('global-switch').getByRole('button', { name: 'Confirm unrevoke' }).click();
  await page.waitForFunction(() => !document.querySelector('[data-testid="global-switch"] .s-killed'));
  check(true, 'global unrevoke (after confirm) clears the global switch');

  // Dark theme and the final state, screenshots.
  await reset(); await pick('stale-token-gap');
  await page.getByRole('button', { name: 'Run', exact: true }).click(); await waitStatus(/^Ran /);
  await setTheme(page, 'dark'); // the top-menu theme control (Auto / Light / Dark)
  check((await page.evaluate(() => document.documentElement.getAttribute('data-theme'))) === 'dark', 'theme toggle switches to dark');
  await shot('stale-token-gap-dark');
  await pick('rate-loop'); await page.getByRole('button', { name: 'Run', exact: true }).click(); await waitStatus(/Ran "Loop/);
  await shot('rate-loop-dark');

  // Destination changes preserve the mounted graph, its selected node and a moved viewport.
  await tab('Diagram').click();
  check(await tab('Diagram').getAttribute('aria-selected') === 'true', 'Diagram is a selected destination');
  check(await page.getByRole('button', { name: 'Run', exact: true }).isEnabled(), 'Diagram retains the complete run controls');
  await page.getByRole('button', { name: 'Zoom In', exact: true }).click();
  await page.getByLabel('Inspect another node').selectOption('audit');
  check(await page.locator('[data-node="audit"]').evaluate((node) => node.classList.contains('selected')), 'the selected diagram box is visibly marked');
  const viewportBefore = await graphTransform();
  const evidenceBefore = await page.locator('.diagram-inspector').innerText();
  const auditNode = page.locator('.react-flow__node').filter({ has: page.locator('[data-node="audit"]') });
  const positionBefore = await auditNode.getAttribute('style');
  const auditBox = await auditNode.boundingBox();
  await page.mouse.move(auditBox.x + auditBox.width / 2, auditBox.y + auditBox.height / 2);
  await page.mouse.down(); await page.mouse.move(auditBox.x + auditBox.width / 2 + 70, auditBox.y + auditBox.height / 2 + 20, { steps: 8 }); await page.mouse.up();
  await page.waitForFunction((before) => [...document.querySelectorAll('.react-flow__node')].find((node) => node.querySelector('[data-node="audit"]'))?.getAttribute('style') !== before, positionBefore);
  const positionMoved = await auditNode.getAttribute('style');
  // Edge auto-pan during the pointer drag is legitimate graph state to preserve too.
  const viewportAfterDrag = await graphTransform();
  check(/translate\([^)]+\)/.test(positionMoved), 'a real pointer drag moves the Audit node in production');
  check(!/scale\(1(?:\.0+)?\)/.test(viewportBefore), `the production zoom moved the graph viewport (${viewportBefore})`);
  await tab('Talk track').click();
  check(await page.getByTestId('talk-track').isVisible(), 'Talk track shows the full presenter script');
  check(/The kill takes effect on the next call/.test(await page.getByTestId('talk-track').innerText()), 'Talk track retains the refusal explanation');
  check((await page.getByTestId('scenario-select').count()) === 0 && (await page.getByTestId('switch-agent-alpha').count()) === 0, 'Talk track does not duplicate run or operator controls');
  await shot('talk-track-dark');
  await tab('Diagram').click();
  await page.waitForFunction((before) => document.querySelector('.react-flow__viewport')?.style.transform === before, viewportAfterDrag);
  check(await graphTransform() === viewportAfterDrag, 'destination changes preserve the diagram viewport');
  check(await page.getByLabel('Inspect another node').inputValue() === 'audit' && /Audit trail/.test(await page.locator('.diagram-inspector').innerText()), 'destination changes preserve node selection and inspector evidence');
  check(await page.locator('.diagram-inspector').innerText() === evidenceBefore, 'destination changes preserve the latest step evidence');
  await page.getByRole('button', { name: 'Text node inspector', exact: true }).click();
  check(await page.getByRole('table', { name: 'Node details', exact: true }).isVisible(), 'the text node inspector is available');
  await shot('diagram-text-dark');
  await page.getByRole('button', { name: 'React Flow diagram', exact: true }).click();
  await page.getByRole('button', { name: 'Reset view', exact: true }).click();
  const auditId = await auditNode.getAttribute('data-id');
  await page.waitForFunction(({ before, id }) => document.querySelector(`.react-flow__node[data-id="${id}"]`)?.getAttribute('style') === before, { before: positionBefore, id: auditId });
  check(await auditNode.getAttribute('style') === positionBefore, 'Reset view restores the dragged Audit node to its public DOM position');
  await page.waitForFunction((before) => document.querySelector('.react-flow__viewport')?.style.transform !== before, viewportAfterDrag);
  check(await graphTransform() !== viewportAfterDrag, 'Reset view restores the diagram viewport');
  await shot('diagram-dark');
  await setTheme(page, 'light');
  await shot('diagram-light');

  const help = page.getByTestId('help-fab');
  await help.focus(); await page.keyboard.press('Enter');
  await page.getByTestId('help-dialog').waitFor();
  check(/ mock|mock |simulat/i.test(await page.getByTestId('help-dialog').innerText()), 'Help explains what is simulated');
  await shot('help-light');
  await page.keyboard.press('Escape');
  check((await page.getByTestId('help-dialog').count()) === 0, 'Escape closes Help');
  check(await help.evaluate((node) => node === document.activeElement), 'Help closes with focus restored to its floating trigger');
  const version = page.getByTestId('version');
  if (await version.count()) {
    await version.click();
    check((await page.getByRole('dialog').count()) > 0, 'the version control opens About');
    await page.keyboard.press('Escape');
    check((await page.getByRole('dialog').count()) === 0, 'Escape closes About');
  }
  await page.getByTestId('presenter').click();
  check(await page.getByTestId('presenter').getAttribute('aria-pressed') === 'true' && (await page.locator('.story').count()) === 0, 'Present switches on without an orphaned story');
  await page.keyboard.press('p');
  check(await page.getByTestId('presenter').getAttribute('aria-pressed') === 'false', 'P exits Present');
  await tab('Run').click();
  await shot('empty-run-light');

  // Eight desktop/compact viewport/theme cells, plus phone coverage below, inspected from full-page production captures.
  for (const theme of ['light', 'dark']) {
    await setTheme(page, theme);
    for (const width of [1600, 1280, 900, 768]) {
      await page.setViewportSize({ width, height: 950 }); await sleep(100);
      const dims = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth, header: document.querySelector('.shell-bar').getBoundingClientRect().height }));
      check(dims.sw <= dims.iw, `${width}px ${theme}: no horizontal overflow (${dims.sw}/${dims.iw})`);
      if (width === 1600) check(dims.header <= 64, `1600px ${theme}: header is one row at most 64px (${dims.header.toFixed(1)})`);
      await shot(`run-${width}-${theme}`);
    }
  }
  await setTheme(page, 'dark');
  await page.setViewportSize({ width: 900, height: 950 });
  await page.getByTestId('menu-button').click();
  check(await page.getByTestId('menu-button').getAttribute('aria-expanded') === 'true', 'compact Menu announces its expanded state');
  const compactSheet = page.getByTestId('menu-sheet');
  check((await compactSheet.getByRole('tab').allTextContents()).join(',') === 'Run,Diagram,Talk track', 'compact Menu carries all three destinations');
  check(await compactSheet.getByRole('group', { name: 'Mode', exact: true }).isVisible(), 'compact Menu preserves Mock/Real visibility');
  check((await compactSheet.getByRole('group', { name: 'Mode', exact: true }).innerText()).includes('Real'), 'compact Menu names the unavailable Real choice');
  await shot('compact-menu-dark');
  await page.keyboard.press('Escape');
  check((await page.getByTestId('menu-sheet').count()) === 0, 'Escape closes the compact Menu');
  check(await page.getByTestId('menu-button').evaluate((node) => node === document.activeElement), 'compact Menu returns focus after Escape');
  await page.getByTestId('menu-button').click();
  await compactSheet.getByRole('tab', { name: 'Talk track', exact: true }).click();
  await page.getByTestId('talk-track').waitFor();
  check((await page.getByTestId('menu-sheet').count()) === 0, 'choosing a compact destination closes its sheet');
  check(await page.getByTestId('menu-button').evaluate((node) => node === document.activeElement), 'compact destination returns focus to Menu');
  await shot('talk-track-900-dark');
  await page.getByTestId('menu-button').click();
  await page.locator('#main').click({ position: { x: 10, y: 420 } });
  await page.getByTestId('menu-sheet').waitFor({ state: 'detached' });
  check(true, 'an outside pointer action closes the compact Menu');
  await page.waitForFunction(() => document.querySelector('[data-testid="menu-button"]') === document.activeElement);
  check(true, 'outside closure restores focus to Menu');
  await page.getByTestId('menu-button').click();

  // Exercise the maximum-length operator value through a real kill request.
  await page.getByTestId('menu-sheet').getByRole('tab', { name: 'Run', exact: true }).click();
  const longOperator = 'x'.repeat(40);
  await page.getByLabel('Operator name').fill(longOperator);
  check((await page.getByLabel('Operator name').inputValue()).length === 40, 'the long operator fixture fills the supported 40-character boundary');
  await reset();
  await page.getByRole('button', { name: 'Kill agent-alpha', exact: true }).click();
  await page.waitForFunction((name) => document.querySelector('[data-testid="stop-alert"]').textContent.includes(name), longOperator);
  check(/Killed/.test(await pill('agent-alpha')), 'the long operator name reaches the real kill path');
  await reset();
  await page.getByLabel('Operator name').fill('on-call-operator');
  await shot('long-operator-900-dark');

  // Mobile width: no horizontal scroll.
  await page.setViewportSize({ width: 390, height: 844 });
  await sleep(300);
  const sw390 = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth }));
  check(sw390.sw <= sw390.iw, `no horizontal scroll at 390px (scrollWidth ${sw390.sw}, innerWidth ${sw390.iw})`);
  await shot('mobile-390-dark');
  await setTheme(page, 'light');
  await sleep(200);
  check((await page.evaluate(() => document.documentElement.getAttribute('data-theme'))) === 'light', 'theme picker switches back to light');
  const sw390l = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth }));
  check(sw390l.sw <= sw390l.iw, `no horizontal scroll at 390px, light (scrollWidth ${sw390l.sw})`);
  await shot('mobile-390-light');
  await page.setViewportSize({ width: 375, height: 812 });
  await page.getByTestId('menu-button').click();
  check(await page.getByTestId('menu-button').getAttribute('aria-expanded') === 'true', 'phone Menu opens');
  await shot('compact-menu-375-light');
  await page.getByTestId('menu-sheet').getByRole('tab', { name: 'Diagram', exact: true }).click();
  // The row copy is intentionally display:none here; read its public keyed state, not a visible-role query.
  check(await page.locator('.top-menu__row .shell-bar__nav [role="tab"][href="#diagram"]').getAttribute('aria-selected') === 'true', 'phone Menu can reach Diagram');
  check(await page.locator('#panel-diagram').isVisible(), 'the phone Diagram panel is visible after closing its Menu');
  check((await page.getByTestId('menu-sheet').count()) === 0, 'phone destination dismisses its Menu');
  const domIds = await page.locator('[id]').evaluateAll((nodes) => nodes.map((node) => node.id));
  check(new Set(domIds).size === domIds.length, 'responsive navigation copies have unique DOM ids');
  check(await page.locator('.shell-bar').evaluate((node) => node.getBoundingClientRect().height <= 64), 'phone header is one row at most 64px');
  const graphFit = await page.evaluate(() => {
    const graph = document.querySelector('.flow-wrap').getBoundingClientRect();
    return [...document.querySelectorAll('.react-flow__node')].every((node) => {
      const box = node.getBoundingClientRect();
      return box.left >= graph.left && box.right <= graph.right && box.top >= graph.top && box.bottom <= graph.bottom;
    });
  });
  check(graphFit, 'every diagram node fits the phone canvas after a narrow-screen resize');
  await shot('diagram-375-light');
  await setTheme(page, 'dark');
  await shot('diagram-375-dark');
  await page.getByTestId('menu-button').click();
  await page.getByTestId('menu-sheet').getByRole('tab', { name: 'Talk track', exact: true }).click();
  await shot('talk-track-375-dark');
  await page.getByTestId('menu-button').click();
  await page.getByTestId('menu-sheet').getByRole('tab', { name: 'Run', exact: true }).click();
  await page.getByTestId('run-status').waitFor();

  check(external.length === 0, `no request left ${base} (${external.length}${external.length ? `: ${external.slice(0, 3).join(', ')}` : ''})`);
  check(errors.length === 0, `no console errors or warnings (${errors.length}${errors.length ? `: ${errors.slice(0, 3).join(' | ')}` : ''})`);

  // KS2: keyboard path to the kill switch, layout reset, label clipping, reduced motion, kill-in-force.
  await reset();
  await page.reload(); await page.getByTestId('gauges-agent-alpha').waitFor(); // a fresh load: the Tab sequence starts at the top
  await page.keyboard.press('Tab'); await page.keyboard.press('Tab');
  check((await active()).includes('Skip to the kill switch'), 'the second Tab stop is the skip link to the kill switch');
  await page.keyboard.press('Enter');
  check(await page.evaluate(() => document.activeElement?.id === 'kill-h'), 'the skip link moves focus to the kill switch heading');
  let presses = 0; let atKill = false;
  for (; presses < 12 && !atKill; presses++) { await page.keyboard.press('Tab'); atKill = (await active()).endsWith('|Kill agent-alpha'); }
  check(atKill, `from the skip link, Kill agent-alpha is ${presses} Tab presses away (was 28)`);
  check((await page.locator('.react-flow__node[tabindex="0"]').count()) === 0, 'diagram boxes are not tab stops');

  // Header Reset restores viewport geometry too. jsdom cannot reliably exercise this;
  // use real visible canvas controls and assert the original viewport and public positions.
  await page.setViewportSize({ width: 1360, height: 900 });
  await page.getByRole('tab', { name: 'Diagram', exact: true }).click();
  const audit = page.locator('.react-flow__node[data-id="audit"]');
  const nodeStyle = () => audit.getAttribute('style');
  await audit.scrollIntoViewIfNeeded();
  const position0 = await nodeStyle();
  const headerViewport0 = await graphTransform();
  await page.locator('.react-flow').evaluate((node) => { node.dataset.e2eMounted = 'kept'; });
  await page.getByRole('button', { name: 'Zoom In', exact: true }).click();
  await page.waitForFunction((before) => document.querySelector('.react-flow__viewport')?.style.transform !== before, headerViewport0, { timeout: WAIT_MS });
  const headerViewportZoomed = await graphTransform();
  const bb = await audit.boundingBox();
  await page.mouse.move(bb.x + bb.width / 2, bb.y + bb.height / 2); await page.mouse.down();
  await page.mouse.move(bb.x + bb.width / 2 + 60, bb.y + bb.height / 2, { steps: 6 }); await page.mouse.up();
  await page.waitForFunction((before) => document.querySelector('.react-flow__node[data-id="audit"]')?.getAttribute('style') !== before, position0);
  check(/\d/.test(position0) && await nodeStyle() !== position0, 'dragging the audit box moves its public node position');
  await page.waitForFunction((before) => document.querySelector('.react-flow__viewport')?.style.transform !== before, headerViewport0, { timeout: WAIT_MS });
  check(await graphTransform() !== headerViewport0, 'the visible diagram Zoom In changes its viewport before header Reset');
  await reset();
  await page.getByTestId('run-status').filter({ hasText: 'Everything reset' }).waitFor();
  check(await nodeStyle() === position0, 'header Reset puts the dragged box back at its public DOM position');
  check(await graphTransform() === headerViewport0, `header Reset refits zoom/pan (${headerViewportZoomed} -> ${await graphTransform()}) without changing the node positions`);
  check(await page.locator('.react-flow[data-e2e-mounted="kept"]').count() === 1, 'header Reset refits without remounting React Flow');

  await tab('Run').click();
  await pick('rate-loop'); await page.getByRole('button', { name: 'Run', exact: true }).click(); await waitStatus(/Ran "Loop/);
  const clip = await page.evaluate(() => { const m = document.querySelector('.mark.m-stop').getBoundingClientRect(); const t = document.querySelector('.timeline').getBoundingClientRect(); return { m: m.left, t: t.left }; });
  check(clip.m >= clip.t - 0.5, `the first timeline label is not clipped on its left edge (label ${clip.m.toFixed(1)}, timeline ${clip.t.toFixed(1)})`);
  await reset();

  const rm = await browser.newContext({ viewport: { width: 1360, height: 900 }, reducedMotion: 'reduce' });
  const rmPage = await rm.newPage();
  await rmPage.addInitScript(() => { sessionStorage.setItem('ks-mode-seen-mock', '1'); sessionStorage.setItem('ks-mode-seen-real', '1'); }); // a second fresh session: skip the modal
  await rmPage.goto(base); await rmPage.getByTestId('gauges-agent-alpha').waitFor();
  await rmPage.getByRole('button', { name: 'Step', exact: true }).click();
  await rmPage.waitForFunction(() => /step 1 of/.test(document.querySelector('[data-testid="progress"]')?.textContent || ''));
  const anims = await rmPage.evaluate(() => [...document.querySelectorAll('.react-flow__edge path')].map((p) => getComputedStyle(p).animationName));
  check(anims.length > 0 && anims.every((a) => a === 'none'), `edges do not animate under prefers-reduced-motion (${[...new Set(anims)].join(',')})`);
  await rm.close();
  await reset();

  await page.getByRole('button', { name: 'Kill agent-alpha' }).click();
  await page.waitForFunction(() => /Killed/.test(document.querySelector('[data-testid="switch-agent-alpha"] .pill').textContent));
  await pick('normal'); await page.getByRole('button', { name: 'Run', exact: true }).click();
  await page.getByText('an operator kill is in force: unrevoke it', { exact: false }).first().waitFor();
  const kst = await api('/api/state');
  check(kst.agents.find((a) => a.id === 'agent-alpha').state === 'killed', 'Run over an operator kill is refused and alpha stays killed (no silent unrevoke)');
  const auditNow = await api('/api/audit');
  check(!auditNow.entries.some((e) => e.type === 'unrevoke'), 'and no unrevoke entry was written');

  // A page on another origin cannot kill: a simple cross-origin POST is refused and changes nothing.
  await reset();
  const other = await ctx.newPage();
  await other.goto('about:blank');
  const sent = await other.evaluate(async (b) => {
    const out = [];
    for (const [url, init] of [['/api/kill', { scope: 'global' }], ['/api/unrevoke', { scope: 'global', operator: 'x' }]]) {
      try { const r = await fetch(b + url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(init) }); out.push(r.status); } catch { out.push('blocked'); }
      try { await fetch(b + url, { method: 'POST', mode: 'no-cors', headers: { 'content-type': 'text/plain' }, body: JSON.stringify(init) }); out.push('sent'); } catch { out.push('blocked'); }
    }
    return out;
  }, base);
  const st = await api('/api/state');
  check(st.global.state === 'armed' && st.agents.every((a) => a.state === 'armed'), `a page on another origin could not kill (${sent.join(',')}); everything is still armed`);
  await other.close();
} catch (e) {
  failures += 1; console.error('FAIL  e2e crashed:', e.message);
} finally {
  await browser.close();
  server.kill();
}
console.log(failures ? `\n${failures} check(s) FAILED` : '\nall checks passed');
process.exit(failures ? 1 : 0);
