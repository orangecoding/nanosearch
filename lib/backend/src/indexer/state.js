/*
 * Copyright (c) 2026 by Christian Kellner.
 * Licensed under Apache-2.0 with Commons Clause and Attribution/Naming Clause
 */

/** @type {Set<import('node:http').ServerResponse>} */
const subscribers = new Set()

let indexing = false

/** @type {{ excludedDirs: number, excludedFiles: number } | null} */
let lastScan = null

/**
 * Returns the set of currently connected SSE clients.
 * @returns {Set<import('node:http').ServerResponse>}
 */
export function getSubscribers() {
  return subscribers
}

/**
 * Returns whether an indexing run is currently in progress.
 * @returns {boolean}
 */
export function isIndexing() {
  return indexing
}

/**
 * Updates the indexing state flag.
 * @param {boolean} value
 */
export function setIndexing(value) {
  indexing = value
}

/**
 * Returns what the most recent scan skipped because of EXCLUDE, or null if
 * nothing has been scanned since the server started.
 * @returns {{ excludedDirs: number, excludedFiles: number } | null}
 */
export function getLastScan() {
  return lastScan
}

/**
 * Remembers what a scan skipped because of EXCLUDE. Kept in memory on purpose:
 * the patterns only change with a restart, which clears this as well, so a
 * remembered count always belongs to the patterns the server is running with.
 * @param {{ excludedDirs: number, excludedFiles: number } | null} counts
 */
export function setLastScan(counts) {
  lastScan = counts
}
