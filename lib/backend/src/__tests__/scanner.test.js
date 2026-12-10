/*
 * Copyright (c) 2026 by Christian Kellner.
 * Licensed under Apache-2.0 with Commons Clause and Attribution/Naming Clause
 */

import { describe, it, expect, afterEach, vi } from 'vitest'
import { mkdir, writeFile, rm, chmod } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { randomUUID } from 'node:crypto'

vi.mock('../config.js', () => ({
  config: {
    extensions: ['.txt', '.md', '.pdf', '.png', '.jpg', '.docx', '.tar.gz'],
    exclude: ['_*', 'private/hidden-docs', '*.draft.txt', '/scratch'],
    logLevel: 'silent',
  },
}))

import { scanDirectory } from '../indexer/scanner.js'

describe('scanDirectory', () => {
  let dir

  afterEach(async () => {
    if (dir) await rm(dir, { recursive: true, force: true })
  })

  it('returns supported files with path, mtime, and size', async () => {
    dir = join(tmpdir(), randomUUID())
    await mkdir(dir, { recursive: true })
    await writeFile(join(dir, 'doc.txt'), 'hello')
    await writeFile(join(dir, 'photo.png'), 'fakeimage')
    await writeFile(join(dir, 'ignored.exe'), 'binary')

    const files = await scanDirectory(dir)
    const names = files.map((f) => f.path.split('/').pop()).sort()
    expect(names).toEqual(['doc.txt', 'photo.png'])
    expect(files[0]).toHaveProperty('mtime')
    expect(files[0]).toHaveProperty('size')
    expect(typeof files[0].mtime).toBe('number')
  })

  it('returns a content hash for every file', async () => {
    dir = join(tmpdir(), randomUUID())
    await mkdir(dir, { recursive: true })
    await writeFile(join(dir, 'empty.txt'), '')

    const [file] = await scanDirectory(dir)
    // sha1 of the empty string - pins both the algorithm and the encoding.
    expect(file.hash).toBe('da39a3ee5e6b4b0d3255bfef95601890afd80709')
  })

  it('gives files with identical content the same hash', async () => {
    dir = join(tmpdir(), randomUUID())
    await mkdir(dir, { recursive: true })
    await writeFile(join(dir, 'a.txt'), 'same bytes')
    await writeFile(join(dir, 'b.txt'), 'same bytes')
    await writeFile(join(dir, 'c.txt'), 'other bytes')

    const files = await scanDirectory(dir)
    const byName = Object.fromEntries(files.map((f) => [f.path.split('/').pop(), f.hash]))
    expect(byName['a.txt']).toBe(byName['b.txt'])
    expect(byName['c.txt']).not.toBe(byName['a.txt'])
  })

  it('hashes every file when there are more files than the concurrency limit', async () => {
    dir = join(tmpdir(), randomUUID())
    await mkdir(dir, { recursive: true })
    for (let i = 0; i < 25; i++) {
      await writeFile(join(dir, `f${i}.txt`), `content ${i}`)
    }

    const files = await scanDirectory(dir)
    expect(files).toHaveLength(25)
    expect(files.every((f) => typeof f.hash === 'string' && f.hash.length === 40)).toBe(true)
    expect(new Set(files.map((f) => f.hash)).size).toBe(25)
  })

  it('returns a null hash for a file it cannot read', async () => {
    dir = join(tmpdir(), randomUUID())
    await mkdir(dir, { recursive: true })
    const locked = join(dir, 'locked.txt')
    await writeFile(locked, 'secret')
    await chmod(locked, 0o000)

    const [file] = await scanDirectory(dir)
    await chmod(locked, 0o600)
    expect(file.hash).toBeNull()
  })

  it('scans subdirectories recursively', async () => {
    dir = join(tmpdir(), randomUUID())
    await mkdir(join(dir, 'sub'), { recursive: true })
    await writeFile(join(dir, 'a.md'), '')
    await writeFile(join(dir, 'sub', 'b.pdf'), '')

    const files = await scanDirectory(dir)
    expect(files).toHaveLength(2)
  })

  it('skips files and directories matching EXCLUDE but keeps their neighbours', async () => {
    dir = join(tmpdir(), randomUUID())
    await mkdir(join(dir, 'taxes', '_old'), { recursive: true })
    await mkdir(join(dir, 'private', 'hidden-docs'), { recursive: true })
    await mkdir(join(dir, 'private', 'keep'), { recursive: true })
    await writeFile(join(dir, 'root.txt'), '')
    await writeFile(join(dir, 'notes.draft.txt'), '')
    await writeFile(join(dir, 'taxes', 'return.pdf'), '')
    await writeFile(join(dir, 'taxes', '_old', 'old.pdf'), '')
    await writeFile(join(dir, 'private', 'hidden-docs', 'secret.pdf'), '')
    await writeFile(join(dir, 'private', 'keep', 'ok.pdf'), '')

    const files = await scanDirectory(dir)
    const relative = files.map((f) => f.path.slice(dir.length + 1)).sort()
    expect(relative).toEqual(['private/keep/ok.pdf', 'root.txt', 'taxes/return.pdf'])
  })

  it('matches path patterns relative to the scanned directory, not the filesystem root', async () => {
    dir = join(tmpdir(), randomUUID())
    await mkdir(join(dir, 'private', 'hidden-docs'), { recursive: true })
    await writeFile(join(dir, 'private', 'hidden-docs', 'secret.pdf'), '')

    // Scanning from inside "private" the pattern "private/hidden-docs" no longer applies.
    const files = await scanDirectory(join(dir, 'private'))
    expect(files.map((f) => f.path.split('/').pop())).toEqual(['secret.pdf'])
  })

  it('anchors a pattern with a leading / to the top of the scanned directory', async () => {
    dir = join(tmpdir(), randomUUID())
    await mkdir(join(dir, 'scratch'), { recursive: true })
    await mkdir(join(dir, 'a', 'scratch'), { recursive: true })
    await writeFile(join(dir, 'scratch', 'top.pdf'), '')
    await writeFile(join(dir, 'a', 'scratch', 'deep.pdf'), '')

    const files = await scanDirectory(dir)
    expect(files.map((f) => f.path.slice(dir.length + 1))).toEqual(['a/scratch/deep.pdf'])
  })

  it('returns empty array for empty directory', async () => {
    dir = join(tmpdir(), randomUUID())
    await mkdir(dir, { recursive: true })
    expect(await scanDirectory(dir)).toEqual([])
  })

  it('does not index extensions not in the configured list', async () => {
    dir = join(tmpdir(), randomUUID())
    await mkdir(dir, { recursive: true })
    await writeFile(join(dir, 'script.py'), 'print("hello")')
    await writeFile(join(dir, 'notes.txt'), 'hello')

    const files = await scanDirectory(dir)
    const names = files.map((f) => f.path.split('/').pop())
    expect(names).toEqual(['notes.txt'])
  })

  it('indexes an extension with two dots as configured, not only its last part', async () => {
    dir = join(tmpdir(), randomUUID())
    await mkdir(dir, { recursive: true })
    await writeFile(join(dir, 'backup.tar.gz'), '')
    await writeFile(join(dir, 'single.gz'), '')

    const files = await scanDirectory(dir)
    expect(files.map((f) => f.path.split('/').pop())).toEqual(['backup.tar.gz'])
  })

  it('leaves a folder that is a search directory of its own to its own scan', async () => {
    dir = join(tmpdir(), randomUUID())
    await mkdir(join(dir, 'sub', '_old'), { recursive: true })
    await mkdir(join(dir, '_scans'), { recursive: true })
    await writeFile(join(dir, 'keep.txt'), '')
    await writeFile(join(dir, 'sub', 'a.txt'), '')
    await writeFile(join(dir, 'sub', '_old', 'b.txt'), '')
    await writeFile(join(dir, '_scans', 's.txt'), '')
    const counts = { excludedDirs: 0, excludedFiles: 0 }

    const files = await scanDirectory(dir, {
      searchDirs: [dir, join(dir, 'sub'), join(dir, '_scans')],
      counts,
    })

    // Not listed twice, and `_scans` is not "skipped" while its own scan indexes it.
    expect(files.map((f) => f.path.split('/').pop())).toEqual(['keep.txt'])
    expect(counts).toEqual({ excludedDirs: 0, excludedFiles: 0 })
  })
})

describe('scanDirectory counting what EXCLUDE keeps out', () => {
  let dir

  afterEach(async () => {
    if (dir) await rm(dir, { recursive: true, force: true })
  })

  /**
   * Scans `dir` and returns what the scan counted as skipped because of EXCLUDE.
   * @param {{ excludedDirs: number, excludedFiles: number }} [counts]
   */
  async function countsAfterScan(counts = { excludedDirs: 0, excludedFiles: 0 }) {
    await scanDirectory(dir, { counts })
    return counts
  }

  it('counts an excluded folder once, however many files it holds', async () => {
    dir = join(tmpdir(), randomUUID())
    await mkdir(join(dir, 'taxes', '_old', 'deeper'), { recursive: true })
    await writeFile(join(dir, 'taxes', 'return.pdf'), '')
    await writeFile(join(dir, 'taxes', '_old', 'a.pdf'), '')
    await writeFile(join(dir, 'taxes', '_old', 'b.pdf'), '')
    await writeFile(join(dir, 'taxes', '_old', 'deeper', 'c.pdf'), '')

    expect(await countsAfterScan()).toEqual({ excludedDirs: 1, excludedFiles: 0 })
  })

  it('counts an excluded file that would have been indexed', async () => {
    dir = join(tmpdir(), randomUUID())
    await mkdir(dir, { recursive: true })
    await writeFile(join(dir, 'keep.txt'), '')
    await writeFile(join(dir, 'notes.draft.txt'), '')
    await writeFile(join(dir, '_cover.PDF'), '')

    expect(await countsAfterScan()).toEqual({ excludedDirs: 0, excludedFiles: 2 })
  })

  it('does not count an excluded file whose extension is not indexed anyway', async () => {
    dir = join(tmpdir(), randomUUID())
    await mkdir(dir, { recursive: true })
    await writeFile(join(dir, '_thumbs.db'), '')
    await writeFile(join(dir, '_setup.exe'), '')

    expect(await countsAfterScan()).toEqual({ excludedDirs: 0, excludedFiles: 0 })
  })

  it('does not count hidden folders, which are skipped with or without EXCLUDE', async () => {
    dir = join(tmpdir(), randomUUID())
    await mkdir(join(dir, '.cache', '_inner'), { recursive: true })
    await writeFile(join(dir, '.cache', '_inner', 'x.pdf'), '')
    await writeFile(join(dir, '.cache', '_y.pdf'), '')
    // Hidden and matched by "*.draft.txt" at the same time: still not EXCLUDE's doing.
    await mkdir(join(dir, '.draft.txt'))

    expect(await countsAfterScan()).toEqual({ excludedDirs: 0, excludedFiles: 0 })
  })

  it('adds to the counts it is given, so one total can span several search directories', async () => {
    dir = join(tmpdir(), randomUUID())
    await mkdir(join(dir, '_old'), { recursive: true })
    await writeFile(join(dir, 'notes.draft.txt'), '')

    expect(await countsAfterScan({ excludedDirs: 5, excludedFiles: 7 })).toEqual({ excludedDirs: 6, excludedFiles: 8 })
  })
})

describe('scanDirectory with index metadata', () => {
  let dir

  afterEach(async () => {
    if (dir) await rm(dir, { recursive: true, force: true })
  })

  /** @returns {Promise<{ path: string, mtime: number, size: number, hash: string }>} */
  async function scanSingleFile() {
    dir = join(tmpdir(), randomUUID())
    await mkdir(dir, { recursive: true })
    await writeFile(join(dir, 'doc.txt'), 'hello')
    const [onDisk] = await scanDirectory(dir)
    return onDisk
  }

  it('reuses the stored hash of a file whose mtime and size are unchanged', async () => {
    const onDisk = await scanSingleFile()

    // A hash the file content could never produce proves it was not re-read.
    const storedMeta = new Map([[onDisk.path, { mtime: onDisk.mtime, size: onDisk.size, hash: 'from-index' }]])
    const [file] = await scanDirectory(dir, { storedMeta })

    expect(file.hash).toBe('from-index')
  })

  it('hashes a file again when its size differs from the index', async () => {
    const onDisk = await scanSingleFile()

    const storedMeta = new Map([[onDisk.path, { mtime: onDisk.mtime, size: onDisk.size + 1, hash: 'from-index' }]])
    const [file] = await scanDirectory(dir, { storedMeta })

    expect(file.hash).toBe(onDisk.hash)
  })

  it('hashes a file whose index row has no hash yet', async () => {
    const onDisk = await scanSingleFile()

    const storedMeta = new Map([[onDisk.path, { mtime: onDisk.mtime, size: onDisk.size, hash: null }]])
    const [file] = await scanDirectory(dir, { storedMeta })

    expect(file.hash).toBe(onDisk.hash)
  })

  it('reports a directory it cannot list', async () => {
    const missing = join(tmpdir(), randomUUID())
    const unreadable = []

    expect(await scanDirectory(missing, { unreadable })).toEqual([])
    expect(unreadable).toEqual([missing])
  })
})
