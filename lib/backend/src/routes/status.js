/*
 * Copyright (c) 2026 by Christian Kellner.
 * Licensed under Apache-2.0 with Commons Clause and Attribution/Naming Clause
 */

import { config } from '../config.js'
import { getIndexStatus } from '../db/queries.js'
import { getLastScan, isIndexing } from '../indexer/state.js'

/**
 * Registers the GET /api/status route.
 * Responds with { indexed, fileCount, indexing, settings, lastScan }.
 * @param {import('fastify').FastifyInstance} fastify
 * @param {{ db: import('better-sqlite3').Database }} options
 */
export default async function statusRoute(fastify, { db }) {
  // What the indexer works with, for the "Index settings" dialog. Picked field
  // by field: these three are the only configuration values that may leave the
  // process, so never spread `config` here.
  const settings = {
    searchDirs: config.searchDirs,
    extensions: config.extensions,
    exclude: config.exclude,
  }

  fastify.get('/api/status', async () => {
    // `indexing` lets a freshly loaded page pick up a run that is already going.
    // `lastScan` is what the most recent scan skipped because of EXCLUDE, null
    // until one has run in this process.
    return { ...getIndexStatus(db), indexing: isIndexing(), settings, lastScan: getLastScan() }
  })
}
