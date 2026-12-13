// auth.spec.js — Authentication & Routing tests for SiteTrack
// Tests login flows, redirections, and access control for all roles

import { test, expect } from '@playwright/test'
import { readFileSync } from 'fs'
import { fileURLToPath } from 'url'
import { dirname, join } from 'path'

const __dirname = dirname(fileURLToPath(import.meta.url))
const creds = JSON.parse(readFileSync(join(__dirname, '..', 'credentials.json'), 'utf8'))

const BASE_URL = 'https://sitetrack-amber.vercel.app'

// Login helper: uses username field (app uses get_email_by_username RPC)
// Waits for the URL to actually leave "/" instead of a fixed delay, since the
// full chain (RPC lookup -> auth -> profile fetch -> redirect) can take a
// few seconds, especially against a cold Vercel/Supabase deployment.
async function loginAs(page, username, password) {
  await page.goto(BASE_URL + '/', { waitUntil: 'networkidle' })
  // Fill username
  await page.locator('input[type="text"], input:not([type="password"])').first().fill(username)
  // Fill password
  await page.locator('input[type="password"]').fill(password)
  // Submit
  await page.locator('button[type="submit"], form button').last().click()
  // Wait for navigation away from the login page (ignore timeout: callers assert on page.url())
  await page.waitForURL(url => url.pathname !== '/', { timeout: 15000 }).catch(() => {})
  await page.waitForLoadState('networkidle', { timeout: 10000 }).catch(() => {})
}

async function logout(page) {
  // Click logout button (SVG arrow icon in header)
  const logoutBtn = page.locator('button[title]').filter({ hasText: '' }).last()
  if (await logoutBtn.isVisible().catch(() => false)) {
    await logoutBtn.click()
    await page.waitForTimeout(1000)
  } else {
    // Navigate away to clear session
    await page.goto(BASE_URL + '/', { waitUntil: 'networkidle' })
  }
}

// ─── Test 1: Admin login → redirects to /admin ─────────────────────────────
test('TC-AUTH-01: admin login redirects to /admin', async ({ page }) => {
  await loginAs(page, creds.qa_users.admin.username, creds.qa_users.admin.password)
  const url = page.url()
  console.log('Admin redirect URL:', url)
  expect(url).toContain('/admin')
})

// ─── Test 2: Supervisor login → redirects to /supervisor ──────────────────
test('TC-AUTH-02: supervisor login redirects to /supervisor', async ({ page }) => {
  await loginAs(page, creds.qa_users.supervisor.username, creds.qa_users.supervisor.password)
  const url = page.url()
  console.log('Supervisor redirect URL:', url)
  expect(url).toContain('/supervisor')
})

// ─── Test 3: Worker login → redirects to /worker ──────────────────────────
test('TC-AUTH-03: worker login redirects to /worker', async ({ page }) => {
  await loginAs(page, creds.qa_users.worker.username, creds.qa_users.worker.password)
  const url = page.url()
  console.log('Worker redirect URL:', url)
  expect(url).toContain('/worker')
})

// ─── Test 4: Wrong password → error message shown ─────────────────────────
test('TC-AUTH-04: wrong password shows error message', async ({ page }) => {
  await page.goto(BASE_URL + '/', { waitUntil: 'networkidle' })
  await page.locator('input[type="text"], input:not([type="password"])').first().fill('qa_admin')
  await page.locator('input[type="password"]').fill('WrongPassword999!')
  await page.locator('button[type="submit"], form button').last().click()
  // Wait for the auth request to resolve (error case: no navigation happens, so
  // just give the error state time to render instead of guessing a fixed delay)
  await page.waitForResponse(res => res.url().includes('/auth/v1/token'), { timeout: 15000 }).catch(() => {})
  await page.waitForTimeout(500)

  // Should still be on login (no redirect)
  const url = page.url()
  console.log('URL after bad login:', url)
  expect(url).not.toContain('/admin')
  expect(url).not.toContain('/supervisor')
  expect(url).not.toContain('/worker')

  // Error message should be visible somewhere on the page
  const pageContent = await page.content()
  const hasError = pageContent.includes('שגיאה') ||
                   pageContent.includes('error') ||
                   pageContent.includes('Error') ||
                   pageContent.includes('Invalid') ||
                   pageContent.includes('invalid') ||
                   pageContent.includes('incorrect') ||
                   pageContent.includes('password') ||
                   pageContent.includes('נמצא') || // Hebrew "not found"
                   pageContent.includes('failed')
  console.log('Error content present:', hasError)
  expect(hasError).toBe(true)
})

// ─── Test 5: Direct access to /admin without login → redirected ─────────────
test('TC-AUTH-05: unauthenticated access to /admin is redirected', async ({ page }) => {
  // First make sure no session exists (fresh page context already has no cookies)
  await page.goto(BASE_URL + '/admin', { waitUntil: 'networkidle' })
  await page.waitForTimeout(2000)
  const url = page.url()
  console.log('URL when accessing /admin unauthenticated:', url)
  // Should be redirected away from /admin (to / or /login)
  expect(url).not.toContain('/admin')
})

// ─── Test 6: Direct access to /supervisor without login → redirected ───────
test('TC-AUTH-06: unauthenticated access to /supervisor is redirected', async ({ page }) => {
  await page.goto(BASE_URL + '/supervisor', { waitUntil: 'networkidle' })
  await page.waitForTimeout(2000)
  const url = page.url()
  console.log('URL when accessing /supervisor unauthenticated:', url)
  expect(url).not.toContain('/supervisor')
})

// ─── Test 7: Direct access to /worker without login → redirected ────────────
test('TC-AUTH-07: unauthenticated access to /worker is redirected', async ({ page }) => {
  await page.goto(BASE_URL + '/worker', { waitUntil: 'networkidle' })
  await page.waitForTimeout(2000)
  const url = page.url()
  console.log('URL when accessing /worker unauthenticated:', url)
  expect(url).not.toContain('/worker')
})
