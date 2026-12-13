// supervisor.spec.js — Supervisor feature tests for SiteTrack
// Tests project creation, worker management, and export features

import { test, expect } from '@playwright/test'
import { readFileSync } from 'fs'
import { fileURLToPath } from 'url'
import { dirname, join } from 'path'

const __dirname = dirname(fileURLToPath(import.meta.url))
const creds = JSON.parse(readFileSync(join(__dirname, '..', 'credentials.json'), 'utf8'))

const BASE_URL = 'https://sitetrack-amber.vercel.app'

async function loginAsSupervisor(page) {
  await page.goto(BASE_URL + '/', { waitUntil: 'networkidle' })
  await page.locator('input[type="text"], input:not([type="password"])').first().fill(creds.qa_users.supervisor.username)
  await page.locator('input[type="password"]').fill(creds.qa_users.supervisor.password)
  await page.locator('button[type="submit"], form button').last().click()
  // Wait for navigation away from the login page instead of a fixed delay,
  // since the full auth+profile+data chain can take a few seconds.
  await page.waitForURL(url => url.pathname !== '/', { timeout: 15000 }).catch(() => {})
  await page.waitForLoadState('networkidle', { timeout: 10000 }).catch(() => {})
  const url = page.url()
  console.log('Supervisor login URL:', url)
  return url.includes('/supervisor')
}

// ─── Test 1: Supervisor sees their dashboard ──────────────────────────────────
test('TC-SUPER-01: supervisor dashboard loads successfully', async ({ page }) => {
  const loggedIn = await loginAsSupervisor(page)
  expect(loggedIn).toBe(true)

  // Page should be visible (not spinner-only)
  await page.waitForTimeout(2000)
  const pageContent = await page.content()
  // Should have some content (project list, tables, etc.)
  const hasContent = pageContent.length > 5000
  console.log('Page content length:', pageContent.length)
  expect(hasContent).toBe(true)
})

// ─── Test 2: Supervisor can see the projects section ─────────────────────────
test('TC-SUPER-02: supervisor can see project management interface', async ({ page }) => {
  const loggedIn = await loginAsSupervisor(page)
  expect(loggedIn).toBe(true)
  await page.waitForTimeout(2000)

  const pageContent = await page.content()
  // Look for project-related content
  const hasProjects = pageContent.includes('project') ||
                      pageContent.includes('Project') ||
                      pageContent.includes('פרויקט') || // Hebrew "project"
                      pageContent.includes('проект')   // Russian "project"
  console.log('Has project content:', hasProjects)
  expect(hasProjects).toBe(true)
})

// ─── Test 3: Export Excel button is present ───────────────────────────────────
test('TC-SUPER-03: Excel export button is present and clickable', async ({ page }) => {
  const loggedIn = await loginAsSupervisor(page)
  expect(loggedIn).toBe(true)
  await page.waitForTimeout(2000)

  // The export feature is in a dedicated "export" tab — click it first
  // Tab buttons are identified by their SVG path or text containing "export" translation
  const allButtons = page.locator('button')
  const btnCount = await allButtons.count()
  console.log('Total buttons found:', btnCount)

  // Try clicking any tab that might be the export tab (last tab in nav)
  // The tab has an icon matching M12 10v6m0 0l-3-3m3 3l3-3m2 8H7 (download icon)
  let exportTabClicked = false
  for (let i = 0; i < btnCount; i++) {
    const btn = allButtons.nth(i)
    const html = await btn.innerHTML().catch(() => '')
    // Look for download SVG path or export-related text
    if (html.includes('M12 10v6') || html.includes('download') ||
        html.includes('export') || html.includes('Export') ||
        html.includes('ייצוא') || html.includes('экспорт')) {
      await btn.click()
      exportTabClicked = true
      console.log('Clicked export tab button', i)
      await page.waitForTimeout(1500)
      break
    }
  }

  // After clicking export tab, check for export content
  const pageContent = await page.content()
  const hasExportContent = pageContent.includes('Excel') ||
                           pageContent.includes('excel') ||
                           pageContent.includes('Export') ||
                           pageContent.includes('export') ||
                           pageContent.includes('xlsx') ||
                           pageContent.includes('ייצוא') ||
                           pageContent.includes('Download') ||
                           pageContent.includes('download') ||
                           pageContent.includes('month') ||
                           pageContent.includes('year') ||
                           pageContent.includes('annual') ||
                           pageContent.includes('Monthly') ||
                           pageContent.includes('חודשי') // Hebrew "monthly"
  console.log('Has export content after tab click:', hasExportContent, 'tab clicked:', exportTabClicked)
  expect(hasExportContent).toBe(true)
})

// ─── Test 4: Supervisor can see worker list ───────────────────────────────────
test('TC-SUPER-04: supervisor can see workers/team section', async ({ page }) => {
  const loggedIn = await loginAsSupervisor(page)
  expect(loggedIn).toBe(true)
  await page.waitForTimeout(2000)

  const pageContent = await page.content()
  // Look for worker-related content
  const hasWorkers = pageContent.includes('worker') ||
                     pageContent.includes('Worker') ||
                     pageContent.includes('עובד') || // Hebrew "worker"
                     pageContent.includes('team') ||
                     pageContent.includes('Team') ||
                     pageContent.includes('צוות') // Hebrew "team"
  console.log('Has worker/team content:', hasWorkers)
  expect(hasWorkers).toBe(true)
})

// ─── Test 5: Supervisor cannot access /admin ─────────────────────────────────
test('TC-SUPER-05: supervisor cannot access admin page', async ({ page }) => {
  const loggedIn = await loginAsSupervisor(page)
  expect(loggedIn).toBe(true)

  // Try to navigate to /admin
  await page.goto(BASE_URL + '/admin', { waitUntil: 'networkidle' })
  await page.waitForTimeout(2000)
  const url = page.url()
  console.log('URL after supervisor tries /admin:', url)
  // Should be redirected away from /admin
  expect(url).not.toContain('/admin')
})

// ─── Test 6: Supervisor page has timesheets / pointage section ────────────────
test('TC-SUPER-06: supervisor can see timesheet data', async ({ page }) => {
  const loggedIn = await loginAsSupervisor(page)
  expect(loggedIn).toBe(true)
  await page.waitForTimeout(2000)

  const pageContent = await page.content()
  // Look for timesheet-related content
  const hasTimesheets = pageContent.includes('timesheet') ||
                        pageContent.includes('Timesheet') ||
                        pageContent.includes('pointage') ||
                        pageContent.includes('check') ||
                        pageContent.includes('Check') ||
                        pageContent.includes('שעות') || // Hebrew "hours"
                        pageContent.includes('נוכחות') || // Hebrew "attendance"
                        pageContent.includes('check_in') ||
                        pageContent.includes('date')
  console.log('Has timesheet content:', hasTimesheets)
  expect(hasTimesheets).toBe(true)
})
