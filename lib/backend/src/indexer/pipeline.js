/*
 * Copyright (c) 2026 by Christian Kellner.
 * Licensed under Apache-2.0 with Commons Clause and Attribution/Naming Clause
 */

import { basename } from 'node:path'
import { scanDirectory } from './scanner.js'
import { extractFile } from './extractor.js'
import { classify } from './diff.js'
import { OcrUnavailableError } from './ocr/unavailable.js'
import { upsertFile, deleteFile, renameFile, refreshFileMeta, getAllFileMeta } from '../db/queries.js'
import { getSubscribers, setLastScan } from './state.js'
import logger from '../logger.js'

/**
 * Runs an incremental indexing pass over the configured directories.
 *
 * The run diffs the scanned files against the index first and only extracts the
 * files that are genuinely new or edited. Deletions, moves and metadata drift
 * are applied as plain database writes, so a scan over an unchanged corpus does
 * no extraction work at all. Progress is reported over that dirty subset rather
 * than over every file on disk.
 *
 * @param {{ db: import('better-sqlite3').Database, dirs: string[] }} options
 * @returns {Promise<{ scanned: number, unchanged: number, added: number, modified: number, moved: number, removed: number, indexed: number, failed: number, excludedDirs: number, excludedFiles: number }>}
 */
export async function runIndexing({ db, dirs }) {
  let processed = 0
  try {
    const storedMeta = getAllFileMeta(db)
    /** @type {string[]} */ const unreadable = []
    // What EXCLUDE keeps out, summed over all search directories.
    const counts = { excludedDirs: 0, excludedFiles: 0 }
    const allFiles = (
      await Promise.all(dirs.map((dir) => scanDirectory(dir, { storedMeta, unreadable, counts, searchDirs: dirs })))
    ).flat()
    if (unreadable.length > 0) {
      logger.warn({ dirs: unreadable }, 'Some directories could not be read - their indexed files are kept as they are')
    }
    const diff = classify(allFiles, storedMeta, unreadable)

    applyStructuralChanges(db, diff)
    // Remembered once the scan's changes are in the index, and long before `done`
    // goes out, because the page asks for the status again as soon as it sees `done`.
    setLastScan(counts)

    // Only new and edited files need extraction; everything else was already
    // handled above without reading a single document.
    const dirty = [...diff.added, ...diff.modified]
    const total = dirty.length
    let failed = 0
    const startTime = Date.now()

    broadcast({
      summary: true,
      scanned: allFiles.length,
      unchanged: diff.unchanged.length,
      added: diff.added.length,
      modified: diff.modified.length,
      moved: diff.moved.length,
      removed: diff.removed.length,
      total,
    })

    for (const file of dirty) {
      try {
        const { content, type } = await extractFile(file.path)
        upsertFile(db, { ...file, type, content })
      } catch (err) {
        failed++
        // Missing OCR tooling hits every image and scanned PDF of a run, so it
        // is logged as one line per file rather than with a full stack trace.
        const reason = err instanceof OcrUnavailableError ? err.message : err
        logger.warn({ path: file.path, err: reason }, 'Failed to extract file, skipping')
      }

      processed++
      const elapsed = Date.now() - startTime
      const avgMs = elapsed / processed
      const eta = processed > 3 ? Math.round(((total - processed) * avgMs) / 1000) : -1
      broadcast({ file: basename(file.path), processed, total, percent: pct(processed, total), eta })
    }

    return {
      scanned: allFiles.length,
      unchanged: diff.unchanged.length,
      added: diff.added.length,
      modified: diff.modified.length,
      moved: diff.moved.length,
      removed: diff.removed.length,
      indexed: processed - failed,
      failed,
      ...counts,
    }
  } finally {
    // Always notify the frontend that indexing finished, also when the scan or
    // a database write failed before the first file was extracted.
    broadcast({ done: true, fileCount: processed })
  }
}

/**
 * Applies every change that does not require reading a document: deleting files
 * that are gone, moving files that only changed path, and writing back metadata
 * for files whose content is unchanged.
 * @param {import('better-sqlite3').Database} db
 * @param {ReturnType<typeof classify>} diff
 */
function applyStructuralChanges(db, diff) {
  for (const file of diff.removed) {
    deleteFile(db, file.path)
    logger.info({ path: file.path }, 'Removed deleted file from index')
  }

  for (const move of diff.moved) {
    renameFile(db, move)
    logger.info({ from: move.from, to: move.to }, 'Moved file in index without re-extracting')
  }

  for (const file of diff.metaRefresh) {
    refreshFileMeta(db, file)
  }
}

/**
 * @param {number} n
 * @param {number} total
 * @returns {number}
 */
function pct(n, total) {
  return total === 0 ? 100 : Math.round((n / total) * 100)
}

/**
 * Sends an SSE event to all connected subscribers.
 * @param {object} event
 */
function broadcast(event) {
  const data = `data: ${JSON.stringify(event)}\n\n`
  for (const res of getSubscribers()) {
    try {
      res.write(data)
    } catch {
      // Client already disconnected - ignore
    }
  }
}
