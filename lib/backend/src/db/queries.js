/*
 * Copyright (c) 2026 by Christian Kellner.
 * Licensed under Apache-2.0 with Commons Clause and Attribution/Naming Clause
 */

import { basename, dirname } from 'node:path'

/** @type {WeakMap<import('better-sqlite3').Database, Map<string, import('better-sqlite3').Statement>>} */
const statementCache = new WeakMap()

/**
 * Returns a prepared statement, compiling each SQL string once per database
 * instead of on every call.
 * @param {import('better-sqlite3').Database} db
 * @param {string} sql
 * @returns {import('better-sqlite3').Statement}
 */
function stmt(db, sql) {
  let cache = statementCache.get(db)
  if (!cache) statementCache.set(db, (cache = new Map()))
  let statement = cache.get(sql)
  if (!statement) cache.set(sql, (statement = db.prepare(sql)))
  return statement
}

/**
 * Deletes a file row and its FTS content. Must run inside a transaction.
 * @param {import('better-sqlite3').Database} db
 * @param {string} path
 */
function removeByPath(db, path) {
  const row = stmt(db, 'DELETE FROM files WHERE path = ? RETURNING id').get(path)
  if (row) stmt(db, 'DELETE FROM files_fts WHERE rowid = ?').run(row.id)
}

/**
 * Inserts or updates a file record and its full-text content.
 * Runs as a single transaction to keep files and files_fts in sync. The FTS
 * row shares its rowid with files.id, so it is addressed without a scan.
 * @param {import('better-sqlite3').Database} db
 * @param {{ path: string, mtime: number, size: number, type: string, content: string, hash?: string | null }} file
 */
export function upsertFile(db, { path, mtime, size, type, content, hash = null }) {
  db.transaction(() => {
    const { id } = stmt(
      db,
      `INSERT INTO files (path, mtime, size, type, hash)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(path) DO UPDATE SET
         mtime = excluded.mtime,
         size = excluded.size,
         type = excluded.type,
         hash = excluded.hash
       RETURNING id`,
    ).get(path, mtime, size, type, hash)
    stmt(db, 'DELETE FROM files_fts WHERE rowid = ?').run(id)
    stmt(db, 'INSERT INTO files_fts (rowid, content) VALUES (?, ?)').run(id, content)
  })()
}

/**
 * Moves an indexed file to a new path without touching its extracted content.
 * A move or rename leaves the bytes untouched, so re-running the extractor
 * (and for scanned PDFs or images, OCR) would be wasted work.
 * @param {import('better-sqlite3').Database} db
 * @param {{ from: string, to: string, mtime: number, size: number, hash: string | null }} move
 */
export function renameFile(db, { from, to, mtime, size, hash }) {
  db.transaction(() => {
    // The destination may still hold a stale row when a file was overwritten
    // by the move; drop it first so the UNIQUE constraint on path holds.
    removeByPath(db, to)
    stmt(db, 'UPDATE files SET path = ?, mtime = ?, size = ?, hash = ? WHERE path = ?').run(to, mtime, size, hash, from)
  })()
}

/**
 * Updates the stored metadata of a file whose content is known to be unchanged.
 * Used to backfill a missing hash and to absorb mtime bumps that did not change
 * the file, so neither costs an extraction.
 * @param {import('better-sqlite3').Database} db
 * @param {{ path: string, mtime: number, size: number, hash: string | null }} file
 */
export function refreshFileMeta(db, { path, mtime, size, hash }) {
  stmt(db, 'UPDATE files SET mtime = ?, size = ?, hash = ? WHERE path = ?').run(mtime, size, hash, path)
}

/**
 * Removes a file and its FTS content from the database.
 * @param {import('better-sqlite3').Database} db
 * @param {string} path
 */
export function deleteFile(db, path) {
  db.transaction(() => removeByPath(db, path))()
}

/**
 * Returns the stored mtime for a path, or null if not indexed.
 * @param {import('better-sqlite3').Database} db
 * @param {string} path
 * @returns {number | null}
 */
export function getFileMtime(db, path) {
  const row = db.prepare('SELECT mtime FROM files WHERE path = ?').get(path)
  return row ? row.mtime : null
}

/**
 * Returns a Map of path → { mtime, size, hash } for every indexed file.
 * Loaded once per run so the pipeline can diff the whole index in memory
 * instead of issuing one query per file.
 * @param {import('better-sqlite3').Database} db
 * @returns {Map<string, { mtime: number, size: number, hash: string | null }>}
 */
export function getAllFileMeta(db) {
  const rows = db.prepare('SELECT path, mtime, size, hash FROM files').all()
  return new Map(rows.map((r) => [r.path, { mtime: r.mtime, size: r.size, hash: r.hash }]))
}

/**
 * Returns the stored content hash for a path, or null when the file is not
 * indexed or was indexed before hashes were recorded.
 * @param {import('better-sqlite3').Database} db
 * @param {string} path
 * @returns {string | null}
 */
export function getFileHash(db, path) {
  const row = db.prepare('SELECT hash FROM files WHERE path = ?').get(path)
  return row ? row.hash : null
}

/**
 * Returns all indexed file paths.
 * @param {import('better-sqlite3').Database} db
 * @returns {string[]}
 */
export function getAllPaths(db) {
  return db
    .prepare('SELECT path FROM files')
    .all()
    .map((r) => r.path)
}

/** A search token is only usable when the tokenizer keeps something of it. */
const HAS_WORD_CHAR = /[\p{L}\p{N}]/u

/**
 * Splits text into the words that can match anything. Tokens made of
 * punctuation only are dropped, since they would match nothing.
 * @param {string} text
 * @returns {string[]}
 */
function searchWords(text) {
  return text
    .trim()
    .split(/\s+/)
    .filter((t) => HAS_WORD_CHAR.test(t))
}

/**
 * Quotes one word for FTS5. Wrapped in double quotes, a word is plain text:
 * punctuation ("invoice.pdf", "user@example.com") and operator words (AND,
 * OR, NOT, NEAR) can no longer produce a syntax error.
 * Default (prefix) mode appends * so partial words match, e.g. "Gesund"
 * finds "Gesundheit". Exact mode matches whole tokens only.
 * @param {string} word
 * @param {boolean} exact
 * @returns {string}
 */
function ftsTerm(word, exact) {
  return `"${word.replace(/"/g, '""')}"${exact ? '' : '*'}`
}

/**
 * Builds an FTS5 query string from raw user input: every word has to appear.
 * e.g. "solar versammlung" -> "solar"* AND "versammlung"*
 * @param {string} raw
 * @param {boolean} exact
 * @returns {string}
 */
function buildQuery(raw, exact) {
  return searchWords(raw)
    .map((t) => ftsTerm(t, exact))
    .join(' AND ')
}

/**
 * Builds an FTS5 expression from word lists, for searches that need more than
 * "all of these words" (the MCP search). An entry of `any` or `none` may hold
 * several words, which then count only together.
 * @param {{ all?: string, any?: string[], none?: string[], exact?: boolean }} words
 *   all: words that all have to appear; any: at least one entry has to appear;
 *   none: no entry may appear.
 * @returns {string} Empty when nothing is left to search for.
 */
export function buildMatch({ all = '', any = [], none = [], exact = false }) {
  const group = (text) => {
    const terms = searchWords(text).map((w) => ftsTerm(w, exact))
    return terms.length > 1 ? `(${terms.join(' AND ')})` : terms[0]
  }
  const required = searchWords(all).map((w) => ftsTerm(w, exact))
  const alternatives = any.map(group).filter(Boolean)
  if (alternatives.length > 0) {
    required.push(alternatives.length === 1 ? alternatives[0] : `(${alternatives.join(' OR ')})`)
  }
  if (required.length === 0) return ''
  const include = required.join(' AND ')
  const excluded = none.map(group).filter(Boolean)
  if (excluded.length === 0) return include
  // FTS5 has no "AND NOT" and binds NOT tighter than AND and OR, so the
  // included part needs its own parentheses for an exclusion to apply to all of it.
  return `(${include}) NOT ${excluded.join(' NOT ')}`
}

// Control characters cannot occur in a search hit by accident, so they mark
// the highlight boundaries until the snippet has been HTML-escaped.
const MARK_OPEN = '\u0001'
const MARK_CLOSE = '\u0002'
const HTML_ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }

/**
 * Turns a raw FTS snippet into HTML that is safe to inject. The snippet is
 * document content, so it is escaped first; only then are the highlight
 * markers replaced with <mark> tags.
 * @param {string} snippet
 * @returns {string}
 */
function toSafeHtml(snippet) {
  return snippet
    .replace(/[&<>"']/g, (c) => HTML_ESCAPES[c])
    .replaceAll(MARK_OPEN, '<mark>')
    .replaceAll(MARK_CLOSE, '</mark>')
}

/**
 * Escapes the characters LIKE treats as wildcards, with a backslash as the ESCAPE character.
 * @param {string} text
 * @returns {string}
 */
function likeEscape(text) {
  return text.replace(/[\\%_]/g, (c) => `\\${c}`)
}

/**
 * Narrows a search down. Every field is optional.
 * @typedef {object} SearchFilters
 * @property {string[]} [extensions] - File extensions, ".pdf" or "pdf". A file has to end in one of them.
 * @property {string} [folder] - Text the file's folder path has to contain, e.g. "Steuern/2024".
 *   Case-insensitive for ASCII letters.
 * @property {number} [modifiedAfter] - Epoch ms; only files changed at or after it.
 * @property {number} [modifiedBefore] - Epoch ms; only files changed before it.
 * @property {number} [limit=15] - Most results to return.
 */

/**
 * Runs an FTS5 expression and returns the best matches first (BM25), with the
 * raw snippet: document text with MARK_OPEN/MARK_CLOSE around the hits.
 * @param {import('better-sqlite3').Database} db
 * @param {string} ftsQuery
 * @param {SearchFilters} [filters]
 * @returns {Array<{ path: string, type: string, mtime: number, size: number, snippet: string }>}
 */
function findMatches(db, ftsQuery, { extensions = [], folder = '', modifiedAfter, modifiedBefore, limit = 15 } = {}) {
  const where = ['files_fts MATCH ?']
  const params = [MARK_OPEN, MARK_CLOSE, ftsQuery]
  if (extensions.length > 0) {
    where.push(`(${extensions.map(() => "f.path LIKE ? ESCAPE '\\'").join(' OR ')})`)
    params.push(...extensions.map((e) => `%${likeEscape(e.startsWith('.') ? e : `.${e}`)}`))
  }
  const folderText = folder.trim().replace(/\/+$/, '')
  if (folderText) {
    // A slash has to follow somewhere, so the text is part of the folder and
    // not only of the file name.
    where.push("f.path LIKE ? ESCAPE '\\'")
    params.push(`%${likeEscape(folderText)}%/%`)
  }
  if (modifiedAfter !== undefined) {
    where.push('f.mtime >= ?')
    params.push(modifiedAfter)
  }
  if (modifiedBefore !== undefined) {
    where.push('f.mtime < ?')
    params.push(modifiedBefore)
  }
  params.push(limit)
  return stmt(
    db,
    `SELECT
       f.path,
       f.type,
       f.mtime,
       f.size,
       snippet(files_fts, 0, ?, ?, '...', 20) AS snippet
     FROM files_fts
     JOIN files f ON f.id = files_fts.rowid
     WHERE ${where.join(' AND ')}
     ORDER BY bm25(files_fts)
     LIMIT ?`,
  ).all(...params)
}

/**
 * Performs a full-text search and returns up to 15 BM25-ranked results.
 * @param {import('better-sqlite3').Database} db
 * @param {string} query
 * @param {boolean} [exact=false] - When true, requires exact token matches.
 * @param {boolean} [prebuilt=false] - When true, query is an already-formatted
 *   FTS5 expression (from the query builder) and bypasses buildQuery entirely.
 * @returns {Array<{ path: string, filename: string, type: string, snippet: string }>}
 *   `snippet` is HTML: escaped document text with <mark> around the hits.
 */
export function search(db, query, exact = false, prebuilt = false) {
  const ftsQuery = prebuilt ? query : buildQuery(query, exact)
  if (!ftsQuery) return []
  return findMatches(db, ftsQuery).map((r) => ({
    path: r.path,
    filename: basename(r.path),
    type: r.type,
    snippet: toSafeHtml(r.snippet),
  }))
}

/**
 * Full-text search with filters, for the MCP tools. The snippet is plain
 * text with the hits in **double asterisks**, not HTML.
 * @param {import('better-sqlite3').Database} db
 * @param {string} ftsQuery - An FTS5 expression, e.g. from buildMatch().
 * @param {SearchFilters} [filters]
 * @returns {Array<{ path: string, filename: string, folder: string, type: string, mtime: number, size: number, snippet: string }>}
 */
export function searchDocuments(db, ftsQuery, filters) {
  return findMatches(db, ftsQuery, filters).map((r) => ({
    path: r.path,
    filename: basename(r.path),
    folder: dirname(r.path),
    type: r.type,
    mtime: r.mtime,
    size: r.size,
    snippet: r.snippet.replaceAll(MARK_OPEN, '**').replaceAll(MARK_CLOSE, '**'),
  }))
}

/**
 * Returns what the index knows about one file, or null when it is not indexed.
 * @param {import('better-sqlite3').Database} db
 * @param {string} path
 * @returns {{ path: string, filename: string, type: string, mtime: number, size: number } | null}
 */
export function getFileMeta(db, path) {
  const row = stmt(db, 'SELECT path, type, mtime, size FROM files WHERE path = ?').get(path)
  return row ? { ...row, filename: basename(row.path) } : null
}

/**
 * Returns the text the indexer extracted from a file (OCR text for scans),
 * or null when the file is not indexed.
 * @param {import('better-sqlite3').Database} db
 * @param {string} path
 * @returns {string | null}
 */
export function getFileText(db, path) {
  const row = stmt(db, 'SELECT t.content FROM files f JOIN files_fts t ON t.rowid = f.id WHERE f.path = ?').get(path)
  return row ? row.content : null
}

/**
 * Reads one value from the settings table.
 * @param {import('better-sqlite3').Database} db
 * @param {string} key
 * @returns {string | null}
 */
export function getSetting(db, key) {
  const row = stmt(db, 'SELECT value FROM settings WHERE key = ?').get(key)
  return row ? row.value : null
}

/**
 * Stores one value in the settings table, replacing the old one.
 * @param {import('better-sqlite3').Database} db
 * @param {string} key
 * @param {string} value
 */
export function setSetting(db, key, value) {
  stmt(db, 'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(
    key,
    value,
  )
}

/**
 * Returns the current index status.
 * @param {import('better-sqlite3').Database} db
 * @returns {{ indexed: boolean, fileCount: number }}
 */
export function getIndexStatus(db) {
  const row = db.prepare('SELECT COUNT(*) AS count FROM files').get()
  return { indexed: row.count > 0, fileCount: row.count }
}

/**
 * Removes all indexed files and their FTS content from the database.
 * Used before a full re-index to start completely fresh.
 * @param {import('better-sqlite3').Database} db
 */
export function clearIndex(db) {
  db.transaction(() => {
    db.prepare('DELETE FROM files').run()
    db.prepare('DELETE FROM files_fts').run()
  })()
}
