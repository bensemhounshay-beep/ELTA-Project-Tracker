import { chromium } from 'playwright';
import PptxGenJS from 'pptxgenjs';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SITE = 'https://sitetrack-amber.vercel.app';
const SS_DIR = path.join(__dirname, '../screenshots');
if (!fs.existsSync(SS_DIR)) fs.mkdirSync(SS_DIR, { recursive: true });

const ACCOUNTS = [
  { username: 'work1@gmail.com',       password: '123456',      role: 'worker',     label: 'Worker' },
  { username: 'supervisor1@gmail.com',  password: 'supervisor1', role: 'supervisor', label: 'Supervisor' },
  { username: 'work2@gmail.com',        password: '123456',      role: 'planning',   label: 'Planning & Control' },
];

// Force English before the React app reads localStorage
async function newCtx(browser) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await ctx.addInitScript(() => {
    localStorage.setItem('sitetrack_lang', 'en');
  });
  return ctx;
}

async function login(page, username, password) {
  await page.goto(SITE, { waitUntil: 'networkidle' });
  await page.waitForTimeout(2000);
  const inputs = page.locator('input');
  await inputs.nth(0).fill(username);
  await inputs.nth(1).fill(password);
  await inputs.nth(1).press('Enter');
  await page.waitForTimeout(3500);
}

async function shot(page, name, waitMs = 1200) {
  await page.waitForTimeout(waitMs);
  const file = path.join(SS_DIR, `${name}.png`);
  await page.screenshot({ path: file, fullPage: false });
  console.log('  📸', name);
  return file;
}

async function clickTab(page, text) {
  const tab = page.locator('nav button, [role="tab"], button').filter({ hasText: new RegExp(`^${text}$`, 'i') }).first();
  if (await tab.count()) {
    await tab.click();
    await page.waitForTimeout(2000);
    return true;
  }
  console.log(`  ⚠ tab not found: "${text}"`);
  return false;
}

async function run() {
  const browser = await chromium.launch({ headless: true });
  const screenshots = [];

  for (const account of ACCOUNTS) {
    console.log(`\n▶ ${account.label}`);
    const ctx = await newCtx(browser);
    const page = await ctx.newPage();
    await login(page, account.username, account.password);

    if (account.role === 'worker') {
      screenshots.push({ label: account.label, file: await shot(page, 'worker_main', 2000), caption: 'Clock in / out' });
    }

    if (account.role === 'supervisor') {
      screenshots.push({ label: account.label, file: await shot(page, 'sup_dashboard', 2000), caption: 'Dashboard' });
      await clickTab(page, 'Attendance');
      screenshots.push({ label: account.label, file: await shot(page, 'sup_attendance'), caption: 'Attendance' });
      await clickTab(page, 'Team');
      screenshots.push({ label: account.label, file: await shot(page, 'sup_team'), caption: 'Team management' });
      await clickTab(page, 'Projects');
      screenshots.push({ label: account.label, file: await shot(page, 'sup_projects'), caption: 'Projects' });
      await clickTab(page, 'Export');
      screenshots.push({ label: account.label, file: await shot(page, 'sup_export'), caption: 'Export' });
    }

    if (account.role === 'planning') {
      screenshots.push({ label: account.label, file: await shot(page, 'plan_dashboard', 2000), caption: 'Dashboard' });
      await clickTab(page, 'Attendance');
      screenshots.push({ label: account.label, file: await shot(page, 'plan_attendance'), caption: 'Attendance' });
      await clickTab(page, 'Real');   // "Real-time status" partial
      screenshots.push({ label: account.label, file: await shot(page, 'plan_realtime'), caption: 'Real-time status' });
      await clickTab(page, 'Export');
      screenshots.push({ label: account.label, file: await shot(page, 'plan_export'), caption: 'Export' });
    }

    await ctx.close();
  }

  await browser.close();

  // ── Build PowerPoint ──────────────────────────────────────────────────────
  console.log('\n📊 Generating PowerPoint…');
  const pptx = new PptxGenJS();
  pptx.layout = 'LAYOUT_WIDE';

  // Title slide
  const title = pptx.addSlide();
  title.background = { color: '0F172A' };
  title.addText('SiteTrack', {
    x: 0, y: 2.2, w: '100%', h: 1.4,
    fontSize: 60, bold: true, color: 'FFFFFF', align: 'center',
  });
  title.addText('Construction time-tracking system', {
    x: 0, y: 3.7, w: '100%', h: 0.7,
    fontSize: 22, color: '64748B', align: 'center',
  });

  const ROLES = {
    'Worker':             { accent: '3B82F6', icon: '👷' },
    'Supervisor':         { accent: '10B981', icon: '🧑‍💼' },
    'Planning & Control': { accent: 'A855F7', icon: '📋' },
  };

  let currentRole = null;
  for (const { label, file, caption } of screenshots) {
    if (!fs.existsSync(file)) { console.log('  ⚠ missing:', file); continue; }

    if (label !== currentRole) {
      currentRole = label;
      const r = ROLES[label] || { accent: '3B82F6', icon: '•' };
      const sec = pptx.addSlide();
      sec.background = { color: '0F172A' };
      sec.addShape(pptx.ShapeType.rect, { x: 5.5, y: 3.35, w: 2.33, h: 0.06, fill: { color: r.accent } });
      sec.addText(`${r.icon}  ${label}`, {
        x: 0, y: 2.6, w: '100%', h: 1.0,
        fontSize: 38, bold: true, color: 'FFFFFF', align: 'center',
      });
    }

    const slide = pptx.addSlide();
    slide.background = { color: '111827' };
    slide.addImage({
      path: file,
      x: 0.1, y: 0.1, w: 13.13, h: 7.0,
      sizing: { type: 'contain', w: 13.13, h: 7.0 },
    });
    // bottom caption bar
    const r = ROLES[label] || { accent: '3B82F6', icon: '' };
    slide.addShape(pptx.ShapeType.rect, { x: 0, y: 7.1, w: '100%', h: 0.4, fill: { color: '1E293B' } });
    slide.addShape(pptx.ShapeType.rect, { x: 0, y: 7.1, w: 0.04, h: 0.4, fill: { color: r.accent } });
    slide.addText(`${label}  ·  ${caption}`, {
      x: 0.2, y: 7.13, w: 13.0, h: 0.3,
      fontSize: 12, color: '94A3B8',
    });
  }

  const outFile = path.join(__dirname, '../SiteTrack_Presentation.pptx');
  await pptx.writeFile({ fileName: outFile });
  console.log(`\n✅ Saved: ${outFile}`);
}

run().catch(e => { console.error(e); process.exit(1); });
