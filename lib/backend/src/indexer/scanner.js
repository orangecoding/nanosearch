/*
 * Copyright (c) 2026 by Christian Kellner.
 * Licensed under Apache-2.0 with Commons Clause and Attribution/Naming Clause
 */

import { readdir, stat } from 'node:fs/promises'
import { createReadStream } from 'node:fs'
import { createHash } from 'node:crypto'
import { join, extname } from 'node:path'
import logger from '../logger.js'
import { config } from '../config.js'
import { compileExclude } from './exclude.js'

/**
 * File extensions to index, driven entirely by the EXTENSIONS env variable.
 * No defaults are baked in - if it is not in the env, it is not indexed.
 */
const SUPPORTED = new Set(config.extensions)

/**
 * Files and directories to skip, driven by the EXCLUDE env variable (glob
 * patterns, see ./exclude.js). Empty by default, so nothing changes unless set.
 */
const isExcluded = compileExclude(config.exclude ?? [])

/**
 * How many files are hashed at the same time. The directory walk already fans
 * out with an unbounded Promise.all, so hashing runs as a separate bounded pass
 * to keep the number of open file descriptors under control on large trees.
 */
const HASH_CONCURRENCY = 8

/**
 * Recursively scans a directory and returns all supported files, each with a
 * content hash. The hash is what lets the indexer tell a genuinely edited file
 * apart from one that merely had its mtime bumped, and lets it recognise a
 * moved file by its content instead of re-extracting it.
 *
 * Reading every byte of the corpus on each scan would be the most expensive
 * part of a run, so a file whose mtime and size still match the index reuses
 * its stored hash and is not read at all.
 * @param {string} dir - Absolute path to the directory to scan.
 * @param {object} [options]
 * @param {Map<string, { mtime: number, size: number, hash: string | null }>} [options.storedMeta]
 *   Indexed metadata by path. Without it every file is hashed.
 * @param {string[]} [options.unreadable] - Receives every directory that could
 *   not be listed, so the caller does not mistake its files for deleted ones.
 * @param {{ excludedDirs: number, excludedFiles: number }} [options.counts] - Counted
 *   up for everything EXCLUDE keeps out of the scan. A folder counts once, since
 *   what is inside it is never listed; a file counts only if it would have been indexed.
 * @returns {Promise<Array<{ path: string, mtime: number, size: number, hash: string | null }>>}
 */
export async function scanDirectory(
  dir,
  { storedMeta, unreadable = [], counts = { excludedDirs: 0, excludedFiles: 0 } } = {},
) {
  const results = []
  await walk(dir, results, unreadable, counts)
  await hashAll(results, storedMeta)
  return results
}

/**
 * Fills in the hash of every scanned file in place, reading at most
 * HASH_CONCURRENCY files at a time and none whose mtime and size are unchanged.
 * @param {Array<{ path: string, mtime: number, size: number, hash?: string | null }>} files
 * @param {Map<string, { mtime: number, size: number, hash: string | null }>} [storedMeta]
 * @returns {Promise<void>}
 */
async function hashAll(files, storedMeta) {
  let next = 0
  const workers = Array.from({ length: Math.min(HASH_CONCURRENCY, files.length) }, async () => {
    while (next < files.length) {
      const file = files[next++]
      const stored = storedMeta?.get(file.path)
      const untouched = stored?.hash != null && stored.mtime === file.mtime && stored.size === file.size
      file.hash = untouched ? stored.hash : await hashFile(file.path)
    }
  })
  await Promise.all(workers)
}

/**
 * Streams a file through sha1. Used to detect content changes, not for
 * security, so collision resistance is not a requirement here.
 * @param {string} path
 * @returns {Promise<string | null>} Hex digest, or null if the file is unreadable.
 */
function hashFile(path) {
  return new Promise((resolve) => {
    const hash = createHash('sha1')
    const stream = createReadStream(path)
    stream.on('data', (chunk) => hash.update(chunk))
    stream.on('end', () => resolve(hash.digest('hex')))
    stream.on('error', (err) => {
      logger.warn({ path, code: err.code }, 'Cannot hash file, falling back to mtime and size')
      resolve(null)
    })
  })
}

/**
 * Whether a directory entry is a regular file with one of the configured extensions.
 * @param {import('node:fs').Dirent} entry
 * @returns {boolean}
 */
function isIndexable(entry) {
  return entry.isFile() && SUPPORTED.has(extname(entry.name).toLowerCase())
}

/**
 * @param {string} dir
 * @param {Array<{ path: string, mtime: number, size: number }>} results
 * @param {string[]} unreadable
 * @param {{ excludedDirs: number, excludedFiles: number }} counts
 * @param {string} [rel] - Path of `dir` relative to the search directory, `/`-separated, used to match path patterns.
 */
async function walk(dir, results, unreadable, counts, rel = '') {
  let entries
  try {
    entries = await readdir(dir, { withFileTypes: true })
  } catch (err) {
    logger.warn({ path: dir, code: err.code }, 'Cannot read directory, skipping')
    unreadable.push(dir)
    return
  }

  await Promise.all(
    entries.map(async (entry) => {
      // Skip hidden directories (names starting with .)
      if (entry.isDirectory() && entry.name.startsWith('.')) return

      const fullPath = join(dir, entry.name)
      const relPath = rel ? `${rel}/${entry.name}` : entry.name
      if (isExcluded(entry.name, relPath)) {
        // Count only where EXCLUDE made the difference.
        if (entry.isDirectory()) counts.excludedDirs++
        else if (isIndexable(entry)) counts.excludedFiles++
        return
      }

      if (entry.isDirectory()) {
        await walk(fullPath, results, unreadable, counts, relPath)
      } else if (isIndexable(entry)) {
        try {
          const s = await stat(fullPath)
          results.push({ path: fullPath, mtime: s.mtimeMs, size: s.size })
        } catch (err) {
          logger.warn({ path: fullPath, code: err.code }, 'Cannot stat file, skipping')
        }
      }
    }),
  )
}
