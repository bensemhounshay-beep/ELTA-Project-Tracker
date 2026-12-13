// worker.spec.js — Worker feature tests for SiteTrack
// Tests worker dashboard, project visibility, and access restrictions

import { test, expect } from '@playwright/test'
import { readFileSync } from 'fs'
import { fileURLToPath } from 'url'
import { dirname, join } from 'path'

const __dirname = dirname(fileURLToPath(import.meta.url))
const creds = JSON.parse(readFileSync(join(__dirname, '..', 'credentials.json'), 'utf8'))

const BASE_URL = 'https://sitetrack-amber.vercel.app'

async function loginAsWorker(page) {
  await page.goto(BASE_URL + '/', { waitUntil: 'networkidle' })
  await page.locator('input[type="text"], input:not([type="password"])').first().fill(creds.qa_users.worker.username)
  await page.locator('input[type="password"]').fill(creds.qa_users.worker.password)
  await page.locator('button[type="submit"], form button').last().click()
  // Wait for navigation away from the login page instead of a fixed delay,
  // since the full auth+profile+data chain can take a few seconds.
  await page.waitForURL(url => url.pathname !== '/', { timeout: 15000 }).catch(() => {})
  await page.waitForLoadState('networkidle', { timeout: 10000 }).catch(() => {})
  const url = page.url()
  console.log('Worker login URL:', url)
  return url.includes('/worker')
}

// ─── Test 1: Worker dashboard loads ──────────────────────────────────────────
test('TC-WORK-01: worker dashboard loads after login', async ({ page }) => {
  const loggedIn = await loginAsWorker(page)
  expect(loggedIn).toBe(true)
  await page.waitForTimeout(1500)

  const pageContent = await page.content()
  const hasContent = pageContent.length > 3000
  console.log('Worker page content length:', pageContent.length)
  expect(hasContent).toBe(true)
})

// ─── Test 2: Worker sees "my projects" section ────────────────────────────────
test('TC-WORK-02: worker sees project list section', async ({ page }) => {
  const loggedIn = await loginAsWorker(page)
  expect(loggedIn).toBe(true)
  await page.waitForTimeout(1500)

  const pageContent = await page.content()
  // Worker page shows projects or "no projects" message
  const hasProjectSection = pageContent.includes('project') ||
                             pageContent.includes('Project') ||
                             pageContent.includes('פרויקט') ||
                             pageContent.includes('noProjects') ||
                             pageContent.includes('no_projects') ||
                             pageContent.includes('myProjects') ||
                             pageContent.includes('Check in') ||
                             pageContent.includes('check in') ||
                             pageContent.includes('כניסה') // Hebrew "entry/check-in"
  console.log('Has project section:', hasProjectSection)
  expect(hasProjectSection).toBe(true)
})

// ─── Test 3: Worker sees GPS / location section ───────────────────────────────
test('TC-WORK-03: worker page shows GPS/location indicator', async ({ page }) => {
  const loggedIn = await loginAsWorker(page)
  expect(loggedIn).toBe(true)
  await page.waitForTimeout(2000)

  const pageContent = await page.content()
  // GPS indicator should be present
  const hasGps = pageContent.includes('GPS') ||
                 pageContent.includes('gps') ||
                 pageContent.includes('location') ||
                 pageContent.includes('Location') ||
                 pageContent.includes('ZONE') ||
                 pageContent.includes('zone') ||
                 pageContent.includes('IN ZONE') ||
                 pageContent.includes('locating') ||
                 pageContent.includes('unavailable') ||
                 pageContent.includes('מיקום') // Hebrew "location"
  console.log('Has GPS indicator:', hasGps)
  expect(hasGps).toBe(true)
})

// ─── Test 4: Worker CANNOT navigate to /admin ────────────────────────────────
test('TC-WORK-04: worker cannot access /admin page', async ({ page }) => {
  const loggedIn = await loginAsWorker(page)
  expect(loggedIn).toBe(true)

  await page.goto(BASE_URL + '/admin', { waitUntil: 'networkidle' })
  await page.waitForTimeout(2000)
  const url = page.url()
  console.log('URL after worker tries /admin:', url)
  expect(url).not.toContain('/admin')
})

// ─── Test 5: Worker CANNOT navigate to /supervisor ───────────────────────────
test('TC-WORK-05: worker cannot access /supervisor page', async ({ page }) => {
  const loggedIn = await loginAsWorker(page)
  expect(loggedIn).toBe(true)

  await page.goto(BASE_URL + '/supervisor', { waitUntil: 'networkidle' })
  await page.waitForTimeout(2000)
  const url = page.url()
  console.log('URL after worker tries /supervisor:', url)
  expect(url).not.toContain('/supervisor')
})

// ─── Test 6: Worker sees today's summary section ─────────────────────────────
test('TC-WORK-06: worker page shows today summary section', async ({ page }) => {
  const loggedIn = await loginAsWorker(page)
  expect(loggedIn).toBe(true)
  await page.waitForTimeout(1500)

  const pageContent = await page.content()
  const hasSummary = pageContent.includes('today') ||
                     pageContent.includes('Today') ||
                     pageContent.includes('summary') ||
                     pageContent.includes('Summary') ||
                     pageContent.includes('היום') || // Hebrew "today"
                     pageContent.includes('total') ||
                     pageContent.includes('Total')
  console.log('Has summary section:', hasSummary)
  expect(hasSummary).toBe(true)
})

// ─── Test 7: Worker greeting shows correct name ───────────────────────────────
test('TC-WORK-07: worker greeting shows user firstname', async ({ page }) => {
  const loggedIn = await loginAsWorker(page)
  expect(loggedIn).toBe(true)
  await page.waitForTimeout(1500)

  const pageContent = await page.content()
  // Worker's firstname is "QA" (set in profile)
  const hasName = pageContent.includes('QA')
  console.log('Greeting includes name "QA":', hasName)
  expect(hasName).toBe(true)
})
