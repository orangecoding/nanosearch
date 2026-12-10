/*
 * Copyright (c) 2026 by Christian Kellner.
 * Licensed under Apache-2.0 with Commons Clause and Attribution/Naming Clause
 */

import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest'
import Fastify from 'fastify'
import { writeFileSync, unlinkSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { createDb } from '../db/schema.js'
import { upsertFile } from '../db/queries.js'
import fileRoute from '../routes/file.js'

vi.mock('../indexer/pipeline.js', () => ({ runIndexing: vi.fn().mockResolvedValue(0) }))
vi.mock('../indexer/state.js', () => ({
  isIndexing: vi.fn().mockReturnValue(false),
  setIndexing: vi.fn(),
  getSubscribers: vi.fn().mockReturnValue(new Set()),
  getLastScan: vi.fn().mockReturnValue(null),
}))
// A fixed configuration instead of the developer's .env, with every field set
// so the status tests can tell which ones leave the process.
vi.mock('../config.js', () => ({
  config: {
    port: 3999,
    host: '127.0.0.9',
    dbPath: '/secret/nanosearch.db',
    searchDirs: ['/docs', '/scans'],
    ocrBackend: 'cli',
    rescanIntervalHours: 7,
    logLevel: 'silent',
    exclude: ['_*', 'Archive/old'],
    extensions: ['.pdf', '.txt'],
  },
}))

import statusRoute from '../routes/status.js'
import searchRoute from '../routes/search.js'
import indexRoute from '../routes/index.js'

async function buildApp(db) {
  const app = Fastify({ logger: false })
  await app.register(statusRoute, { db })
  await app.register(searchRoute, { db })
  await app.register(indexRoute, { db })
  await app.ready()
  return app
}

describe('GET /api/status', () => {
  it('returns indexed: false when db is empty', async () => {
    const app = await buildApp(createDb(':memory:'))
    const res = await app.inject({ method: 'GET', url: '/api/status' })
    expect(res.statusCode).toBe(200)
    expect(JSON.parse(res.body)).toMatchObject({ indexed: false, fileCount: 0 })
  })

  it('returns indexed: true with correct fileCount', async () => {
    const db = createDb(':memory:')
    upsertFile(db, { path: '/a.txt', mtime: 1, size: 1, type: 'txt', content: 'x' })
    const app = await buildApp(db)
    const res = await app.inject({ method: 'GET', url: '/api/status' })
    expect(JSON.parse(res.body)).toMatchObject({ indexed: true, fileCount: 1 })
  })

  it('returns the active search directories, extensions and exclude patterns', async () => {
    const app = await buildApp(createDb(':memory:'))
    const res = await app.inject({ method: 'GET', url: '/api/status' })
    expect(JSON.parse(res.body).settings).toEqual({
      searchDirs: ['/docs', '/scans'],
      extensions: ['.pdf', '.txt'],
      exclude: ['_*', 'Archive/old'],
    })
  })

  it('exposes nothing else from the configuration', async () => {
    const app = await buildApp(createDb(':memory:'))
    const res = await app.inject({ method: 'GET', url: '/api/status' })
    expect(Object.keys(JSON.parse(res.body)).sort()).toEqual([
      'fileCount',
      'indexed',
      'indexing',
      'lastScan',
      'settings',
    ])
    expect(res.body).not.toContain('/secret/nanosearch.db')
  })

  it('has no last scan to report before one has run', async () => {
    const app = await buildApp(createDb(':memory:'))
    const res = await app.inject({ method: 'GET', url: '/api/status' })
    expect(JSON.parse(res.body).lastScan).toBeNull()
  })

  it('reports what the most recent scan skipped because of EXCLUDE', async () => {
    const { getLastScan } = await import('../indexer/state.js')
    const app = await buildApp(createDb(':memory:'))
    // Set after the route is registered: a run can finish at any time.
    getLastScan.mockReturnValue({ excludedDirs: 2, excludedFiles: 5 })
    const res = await app.inject({ method: 'GET', url: '/api/status' })
    getLastScan.mockReturnValue(null)
    expect(JSON.parse(res.body).lastScan).toEqual({ excludedDirs: 2, excludedFiles: 5 })
  })
})

describe('GET /api/status while indexing', () => {
  it('reports a run that is in progress', async () => {
    const { isIndexing } = await import('../indexer/state.js')
    isIndexing.mockReturnValue(true)
    const app = await buildApp(createDb(':memory:'))
    const res = await app.inject({ method: 'GET', url: '/api/status' })
    isIndexing.mockReturnValue(false)
    expect(JSON.parse(res.body)).toMatchObject({ indexing: true })
  })
})

describe('GET /api/search', () => {
  it('returns empty array for empty query', async () => {
    const app = await buildApp(createDb(':memory:'))
    const res = await app.inject({ method: 'GET', url: '/api/search?q=' })
    expect(JSON.parse(res.body)).toEqual([])
  })

  it('returns matches', async () => {
    const db = createDb(':memory:')
    upsertFile(db, { path: '/doc.txt', mtime: 1, size: 1, type: 'txt', content: 'nanosearch fulltext' })
    const app = await buildApp(db)
    const res = await app.inject({ method: 'GET', url: '/api/search?q=nanosearch' })
    const body = JSON.parse(res.body)
    expect(body).toHaveLength(1)
    expect(body[0].path).toBe('/doc.txt')
  })

  it('returns empty array for unknown search term', async () => {
    const db = createDb(':memory:')
    upsertFile(db, { path: '/doc.txt', mtime: 1, size: 1, type: 'txt', content: 'hello world' })
    const app = await buildApp(db)
    const res = await app.inject({ method: 'GET', url: '/api/search?q=zzznomatch' })
    expect(JSON.parse(res.body)).toEqual([])
  })
})

describe('POST /api/index', () => {
  it('returns 202 when not already indexing', async () => {
    const { isIndexing } = await import('../indexer/state.js')
    isIndexing.mockReturnValue(false)
    const app = await buildApp(createDb(':memory:'))
    const res = await app.inject({ method: 'POST', url: '/api/index' })
    expect(res.statusCode).toBe(202)
  })

  it('returns 409 when already indexing', async () => {
    const { isIndexing } = await import('../indexer/state.js')
    isIndexing.mockReturnValue(true)
    const app = await buildApp(createDb(':memory:'))
    const res = await app.inject({ method: 'POST', url: '/api/index' })
    expect(res.statusCode).toBe(409)
  })
})

// Update buildApp to include fileRoute:
async function buildAppWithFile(db) {
  const app = Fastify({ logger: false })
  await app.register(statusRoute, { db })
  await app.register(searchRoute, { db })
  await app.register(indexRoute, { db })
  await app.register(fileRoute, { db })
  await app.ready()
  return app
}

describe('GET /api/file/info', () => {
  it('returns what the viewer needs for an indexed file', async () => {
    const db = createDb(':memory:')
    upsertFile(db, { path: '/docs/Steuern/bescheid.pdf', mtime: 1, size: 1, type: 'pdf', content: 'x' })
    const app = await buildAppWithFile(db)
    const res = await app.inject({ method: 'GET', url: '/api/file/info?path=%2Fdocs%2FSteuern%2Fbescheid.pdf' })
    expect(JSON.parse(res.body)).toEqual({ path: '/docs/Steuern/bescheid.pdf', filename: 'bescheid.pdf', type: 'pdf' })
  })

  it('returns 404 for a file outside the index and 400 without a path', async () => {
    const app = await buildAppWithFile(createDb(':memory:'))
    expect((await app.inject({ method: 'GET', url: '/api/file/info?path=/etc/passwd' })).statusCode).toBe(404)
    expect((await app.inject({ method: 'GET', url: '/api/file/info' })).statusCode).toBe(400)
  })
})

describe('GET /api/file', () => {
  const tmpPath = join(tmpdir(), 'nanosearch-test.txt')

  beforeAll(() => writeFileSync(tmpPath, 'hello world'))
  afterAll(() => unlinkSync(tmpPath))

  it('returns 400 when path is missing', async () => {
    const app = await buildAppWithFile(createDb(':memory:'))
    const res = await app.inject({ method: 'GET', url: '/api/file' })
    expect(res.statusCode).toBe(400)
  })

  it('returns 404 when path is not in index', async () => {
    const app = await buildAppWithFile(createDb(':memory:'))
    const res = await app.inject({ method: 'GET', url: '/api/file?path=/nonexistent.txt' })
    expect(res.statusCode).toBe(404)
  })

  it('returns file content with correct status when path is indexed', async () => {
    const db = createDb(':memory:')
    upsertFile(db, { path: tmpPath, mtime: 1, size: 11, type: 'txt', content: 'hello world' })
    const app = await buildAppWithFile(db)
    const res = await app.inject({ method: 'GET', url: `/api/file?path=${encodeURIComponent(tmpPath)}` })
    expect(res.statusCode).toBe(200)
    expect(res.body).toBe('hello world')
  })

  it('sets text/plain content-type for .txt files', async () => {
    const db = createDb(':memory:')
    upsertFile(db, { path: tmpPath, mtime: 1, size: 11, type: 'txt', content: 'hello world' })
    const app = await buildAppWithFile(db)
    const res = await app.inject({ method: 'GET', url: `/api/file?path=${encodeURIComponent(tmpPath)}` })
    expect(res.headers['content-type']).toMatch(/text\/plain/)
  })

  it('forbids MIME sniffing and sandboxes the served file', async () => {
    const db = createDb(':memory:')
    upsertFile(db, { path: tmpPath, mtime: 1, size: 11, type: 'txt', content: 'hello world' })
    const app = await buildAppWithFile(db)
    const res = await app.inject({ method: 'GET', url: `/api/file?path=${encodeURIComponent(tmpPath)}` })
    expect(res.headers['x-content-type-options']).toBe('nosniff')
    expect(res.headers['content-security-policy']).toBe('sandbox')
  })

  it('serves an indexed HTML file sandboxed, so its scripts cannot reach the API', async () => {
    const htmlPath = join(tmpdir(), 'nanosearch-test.html')
    writeFileSync(htmlPath, '<script>fetch("/api/search?q=x")</script>')
    const db = createDb(':memory:')
    upsertFile(db, { path: htmlPath, mtime: 1, size: 1, type: 'html', content: 'x' })
    const app = await buildAppWithFile(db)
    const res = await app.inject({ method: 'GET', url: `/api/file?path=${encodeURIComponent(htmlPath)}` })
    unlinkSync(htmlPath)
    expect(res.headers['content-type']).toMatch(/text\/html/)
    expect(res.headers['content-security-policy']).toBe('sandbox')
  })

  it('does not sandbox PDFs, which browsers refuse to display sandboxed', async () => {
    const pdfPath = join(tmpdir(), 'nanosearch-test.pdf')
    writeFileSync(pdfPath, '%PDF-1.4')
    const db = createDb(':memory:')
    upsertFile(db, { path: pdfPath, mtime: 1, size: 1, type: 'pdf', content: 'x' })
    const app = await buildAppWithFile(db)
    const res = await app.inject({ method: 'GET', url: `/api/file?path=${encodeURIComponent(pdfPath)}` })
    unlinkSync(pdfPath)
    expect(res.headers['content-security-policy']).toBeUndefined()
    expect(res.headers['x-content-type-options']).toBe('nosniff')
  })

  it('returns 404 for an indexed path that is a directory', async () => {
    const db = createDb(':memory:')
    upsertFile(db, { path: tmpdir(), mtime: 1, size: 0, type: 'txt', content: '' })
    const app = await buildAppWithFile(db)
    const res = await app.inject({ method: 'GET', url: `/api/file?path=${encodeURIComponent(tmpdir())}` })
    expect(res.statusCode).toBe(404)
  })

  it('returns 404 when file is indexed but missing from disk', async () => {
    const db = createDb(':memory:')
    upsertFile(db, { path: '/tmp/nanosearch-gone.txt', mtime: 1, size: 0, type: 'txt', content: '' })
    const app = await buildAppWithFile(db)
    const res = await app.inject({ method: 'GET', url: '/api/file?path=/tmp/nanosearch-gone.txt' })
    expect(res.statusCode).toBe(404)
    expect(JSON.parse(res.body).error).toBe('File not found on disk')
  })
})
