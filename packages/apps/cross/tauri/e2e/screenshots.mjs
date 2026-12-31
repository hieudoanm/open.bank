/**
 * E2E screenshot capture — renders the production bundle (dist/) in
 * headless Chromium and saves PNGs into ../screenshots/.
 *
 * Usage: pnpm e2e:screenshots   (run `pnpm build` first if dist/ is stale)
 */

import { createServer } from 'node:http'
import { mkdir, readFile, stat } from 'node:fs/promises'
import { extname, join, normalize, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const DIST_DIR = join(ROOT, 'dist')
const SHOTS_DIR = join(ROOT, 'screenshots')

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
}

async function resolveFile(urlPath) {
  let file = normalize(join(DIST_DIR, decodeURIComponent(urlPath)))
  if (file !== DIST_DIR && !file.startsWith(`${DIST_DIR}${sep}`)) return null
  const fileStat = await stat(file).catch(() => null)
  if (fileStat?.isDirectory()) file = join(file, 'index.html')
  if ((await stat(file).catch(() => null))?.isFile()) return file
  // SPA fallback: client-side routers render deep paths from the root shell
  const fallback = join(DIST_DIR, 'index.html')
  return (await stat(fallback).catch(() => null))?.isFile() ? fallback : null
}

function serve() {
  return new Promise((resolve) => {
    const server = createServer(async (req, res) => {
      const file = await resolveFile(new URL(req.url ?? '/', 'http://localhost').pathname)
      if (!file) {
        res.writeHead(404).end('not found')
        return
      }
      res.writeHead(200, {
        'content-type': MIME[extname(file)] ?? 'application/octet-stream',
        'cache-control': 'no-store',
      })
      res.end(await readFile(file))
    })
    server.listen(0, '127.0.0.1', () => resolve(server))
  })
}

if (!(await stat(DIST_DIR).catch(() => null))?.isDirectory()) {
  throw new Error(`production bundle not found at ${DIST_DIR}; run pnpm build first`)
}

await mkdir(SHOTS_DIR, { recursive: true })
const server = await serve()
const base = `http://127.0.0.1:${server.address().port}`
const browser = await chromium.launch()

try {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    deviceScaleFactor: 2,
  })
  const page = await context.newPage()

  // Deterministic demo fixtures — the screenshot harness never needs the live
  // stack. API responses are intercepted and answered with a coherent dataset:
  // one account, a settled incoming transfer, and a pending outgoing one.
  const ACCOUNT_ID = '11111111-1111-4111-8111-111111111111'
  const COUNTERPARTY_ID = '22222222-2222-4222-8222-222222222222'
  const TRANSFER_ID = '33333333-3333-4333-8333-333333333333'
  const now = Date.now()
  const iso = (msAgo) => new Date(now - msAgo).toISOString()

  const session = {
    user: {
      userId: '00000000-0000-4000-8000-000000000001',
      accountId: ACCOUNT_ID,
      email: 'ada@example.com',
    },
    accessToken: 'demo-access-token',
    refreshToken: 'demo-refresh-token',
  }

  const balance = {
    accountId: ACCOUNT_ID,
    balanceCents: 124055,
    currencyCode: 'USD',
    updatedAt: iso(60_000),
  }

  const transactions = {
    transactions: [
      {
        transactionId: 'tx-0005',
        transferId: TRANSFER_ID,
        type: 'debit',
        amountCents: 2500,
        counterpartyAccountId: COUNTERPARTY_ID,
        status: 'pending',
        createdAt: iso(5 * 60_000),
      },
      {
        transactionId: 'tx-0004',
        transferId: '44444444-4444-4444-8444-444444444444',
        type: 'credit',
        amountCents: 120000,
        counterpartyAccountId: COUNTERPARTY_ID,
        status: 'completed',
        createdAt: iso(26 * 3_600_000),
      },
      {
        transactionId: 'tx-0003',
        transferId: '55555555-5555-4555-8555-555555555555',
        type: 'debit',
        amountCents: 4599,
        counterpartyAccountId: COUNTERPARTY_ID,
        status: 'completed',
        createdAt: iso(50 * 3_600_000),
      },
      {
        transactionId: 'tx-0002',
        transferId: '66666666-6666-4666-8666-666666666666',
        type: 'credit',
        amountCents: 8000,
        counterpartyAccountId: COUNTERPARTY_ID,
        status: 'completed',
        createdAt: iso(96 * 3_600_000),
      },
      {
        transactionId: 'tx-0001',
        transferId: null,
        type: 'credit',
        amountCents: 100000,
        counterpartyAccountId: COUNTERPARTY_ID,
        status: 'completed',
        createdAt: iso(120 * 3_600_000),
      },
    ],
    nextCursor: null,
    hasMore: false,
  }

  const transfer = {
    transferId: TRANSFER_ID,
    status: 'completed',
    createdAt: iso(5 * 60_000),
    amountCents: 2500,
    sourceAccountId: ACCOUNT_ID,
    destinationAccountId: COUNTERPARTY_ID,
    updatedAt: iso(4 * 60_000),
    failureReason: null,
  }

  const json = (body, status = 200) => ({
    status,
    contentType: 'application/json',
    body: JSON.stringify(body),
  })

  const installApiFixtures = async (target) => {
    await target.route('**/api/v1/accounts/*/balance', (route) => route.fulfill(json(balance)))
    await target.route('**/api/v1/accounts/*/transactions**', (route) =>
      route.fulfill(json(transactions)),
    )
    await target.route('**/api/v1/transfers/*', (route) => route.fulfill(json(transfer)))
    await target.route('**/api/v1/transfers', (route) => route.fulfill(json(transfer, 202)))
    await target.route('**/api/v1/refresh', (route) =>
      route.fulfill(
        json({
          userId: session.user.userId,
          accountId: ACCOUNT_ID,
          accessToken: 'demo-access-token',
          refreshToken: 'demo-refresh-token',
          tokenType: 'Bearer',
          expiresIn: 900,
        }),
      ),
    )
  }

  const seedSession = async (target) => {
    await target.addInitScript((stored) => {
      sessionStorage.setItem('open.bank.session', JSON.stringify(stored))
    }, session)
  }

  let authedReady = false

  const shots = [
    ['login', '/login', 1000, false],
    ['register', '/register', 1000, false],
    ['dashboard', '/', 1500, true],
    ['transfer', '/transfer', 1500, true],
    ['transfer-status', `/transfer/${TRANSFER_ID}`, 1500, true],
    ['transactions', '/transactions', 1500, true],
  ]

  for (const [index, [name, path, waitMs, authed]] of shots.entries()) {
    const file = `${String(index).padStart(2, '0')}-${name}.png`
    if (authed && !authedReady) {
      await installApiFixtures(page)
      await seedSession(page)
      authedReady = true
    }
    const response = await page.goto(`${base}${path}`, {
      waitUntil: 'networkidle',
    })
    if (response && !response.ok()) {
      throw new Error(`${path} → HTTP ${response.status()}`)
    }
    if (authed && page.url().includes('/login')) {
      throw new Error(`${path} redirected to login — session seeding failed`)
    }
    await page.waitForTimeout(waitMs ?? 1000)
    await page.screenshot({ path: join(SHOTS_DIR, file) })
    console.log(`saved screenshots/${file}`)
  }
  await context.close()
} finally {
  await browser.close()
  server.close()
}
