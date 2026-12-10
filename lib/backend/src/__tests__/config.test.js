/*
 * Copyright (c) 2026 by Christian Kellner.
 * Licensed under Apache-2.0 with Commons Clause and Attribution/Naming Clause
 */

import { describe, it, expect, vi, afterEach } from 'vitest'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const projectRoot = join(dirname(fileURLToPath(import.meta.url)), '../../../..')

/**
 * Loads the configuration afresh with SEARCH_DIRS set to `value`.
 * @param {string} value
 * @returns {Promise<string[]>}
 */
async function searchDirsFor(value) {
  vi.stubEnv('SEARCH_DIRS', value)
  vi.resetModules()
  const { config } = await import('../config.js')
  return config.searchDirs
}

describe('config.searchDirs', () => {
  afterEach(() => vi.unstubAllEnvs())

  it('resolves a relative folder against the project root, as DB_PATH does', async () => {
    expect(await searchDirsFor('./docs')).toEqual([join(projectRoot, 'docs')])
  })

  it('lists a folder once, however it is written', async () => {
    expect(await searchDirsFor('/volume1/docs, /volume1/docs/ ,/volume1//docs')).toEqual(['/volume1/docs'])
  })
})
