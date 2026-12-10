/*
 * Copyright (c) 2026 by Christian Kellner.
 * Licensed under Apache-2.0 with Commons Clause and Attribution/Naming Clause
 */

/**
 * Settings of the MCP server, stored in the settings table:
 *   mcp.token          the access token, in plain text so Settings can show and copy it
 *   mcp.disabledTools  JSON array of the tools the user switched off. Every tool
 *                      is on by default, so one added later starts switched on.
 */

import { randomBytes, createHash, timingSafeEqual } from 'node:crypto'
import { getSetting, setSetting } from '../db/queries.js'

/** Prefix of every token, so a leaked one is recognisable in logs and secret scanners. */
const TOKEN_PREFIX = 'ns_mcp_'

/** @returns {string} A new random token: the prefix plus 32 random bytes, base64url. */
function generateToken() {
  return TOKEN_PREFIX + randomBytes(32).toString('base64url')
}

/**
 * Returns the access token. The first call creates one, so the MCP server is
 * usable without any setup step and never runs without a token.
 * @param {import('better-sqlite3').Database} db
 * @returns {string}
 */
export function getMcpToken(db) {
  let token = getSetting(db, 'mcp.token')
  if (!token) {
    token = generateToken()
    setSetting(db, 'mcp.token', token)
  }
  return token
}

/**
 * Replaces the access token. The old one stops working with the next request.
 * @param {import('better-sqlite3').Database} db
 * @returns {string} The new token.
 */
export function rotateMcpToken(db) {
  const token = generateToken()
  setSetting(db, 'mcp.token', token)
  return token
}

/**
 * Compares a token from a request with the current one in constant time.
 * Hashing first gives both buffers the same length, which timingSafeEqual requires.
 * @param {import('better-sqlite3').Database} db
 * @param {string} given
 * @returns {boolean}
 */
export function isMcpToken(db, given) {
  const a = createHash('sha256').update(given, 'utf8').digest()
  const b = createHash('sha256').update(getMcpToken(db), 'utf8').digest()
  return timingSafeEqual(a, b)
}

/**
 * Names of the tools the user switched off.
 * @param {import('better-sqlite3').Database} db
 * @returns {Set<string>}
 */
export function getDisabledTools(db) {
  try {
    const stored = JSON.parse(getSetting(db, 'mcp.disabledTools') ?? '[]')
    return new Set(Array.isArray(stored) ? stored.filter((name) => typeof name === 'string') : [])
  } catch {
    return new Set()
  }
}

/**
 * Switches one tool on or off. Counts from the next MCP request on.
 * @param {import('better-sqlite3').Database} db
 * @param {string} name
 * @param {boolean} enabled
 */
export function setToolEnabled(db, name, enabled) {
  const disabled = getDisabledTools(db)
  if (enabled) disabled.delete(name)
  else disabled.add(name)
  setSetting(db, 'mcp.disabledTools', JSON.stringify([...disabled].sort()))
}
