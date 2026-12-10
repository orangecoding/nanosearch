/*
 * Copyright (c) 2026 by Christian Kellner.
 * Licensed under Apache-2.0 with Commons Clause and Attribution/Naming Clause
 */

import { config as loadEnv } from 'dotenv'
import { dirname, join, isAbsolute, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const __rootDir = join(dirname(fileURLToPath(import.meta.url)), '../../..')

// Load .env as defaults only — do not override vars already set in the environment
// (e.g. by docker-compose or the shell), so deployment config always wins.
loadEnv({ path: join(__rootDir, '.env'), quiet: true })

/**
 * Resolves a path against the project root so that relative paths in .env
 * (e.g. ./db/nanosearch.db) always resolve from the repo root, not from
 * the process cwd (which varies depending on where node is started from).
 * @param {string} p
 * @returns {string}
 */
function fromRoot(p) {
  return isAbsolute(p) ? p : join(__rootDir, p)
}

/**
 * Application configuration loaded from environment variables.
 */
export const config = {
  port: parseInt(process.env.PORT ?? '3000', 10),
  // Interface to listen on. Loopback by default: the API has no authentication
  // and serves the indexed documents, so it must be opted into deliberately
  // (HOST=0.0.0.0, as the Docker image does) before it is reachable from the network.
  host: process.env.HOST || '127.0.0.1',
  dbPath: fromRoot(process.env.DB_PATH ?? './db/nanosearch.db'),
  // Resolved and normalized, so a folder written twice (with a trailing slash,
  // say) is scanned once, and the UI shows the folder that is really scanned.
  searchDirs: [
    ...new Set(
      (process.env.SEARCH_DIRS ?? '')
        .split(',')
        .map((d) => d.trim())
        .filter(Boolean)
        .map((d) => resolve(__rootDir, d)),
    ),
  ],
  ocrBackend: process.env.OCR_BACKEND ?? 'js',
  // Automatic re-scan interval in hours. 0 (or negative/invalid) disables periodic re-indexing.
  rescanIntervalHours: Math.max(0, parseFloat(process.env.RESCAN_INTERVAL_HOURS ?? '0') || 0),
  logLevel: process.env.LOG_LEVEL ?? 'info',
  // Glob patterns for files and directories to skip, e.g. "_*,@Recycle,Archive/old".
  exclude: (process.env.EXCLUDE ?? '')
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean),
  extensions: (process.env.EXTENSIONS ?? '')
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean)
    .map((e) => (e.startsWith('.') ? e : `.${e}`)),
}
