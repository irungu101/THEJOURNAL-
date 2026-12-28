import { existsSync } from 'node:fs'
import { defineConfig } from '@playwright/test'

const EDGE_PATH =
  process.env.E2E_EDGE_PATH ??
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
const useEdge = process.env.E2E_CHANNEL !== 'chromium' && existsSync(EDGE_PATH)

export default defineConfig({
  testDir: './tests',
  timeout: 120_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list']],
  outputDir: './test-results',
  use: {
    baseURL: process.env.E2E_BASE_URL ?? 'http://127.0.0.1:8000',
    channel: useEdge ? 'msedge' : undefined,
    headless: true,
    viewport: { width: 1280, height: 900 },
    screenshot: 'only-on-failure',
    trace: 'off',
  },
})
