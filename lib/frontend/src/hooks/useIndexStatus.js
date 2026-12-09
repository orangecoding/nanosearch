/*
 * Copyright (c) 2026 by Christian Kellner.
 * Licensed under Apache-2.0 with Commons Clause and Attribution/Naming Clause
 */

import { useState, useCallback, useEffect } from 'react'

/**
 * What the server indexes with, as returned by GET /api/status.
 * @typedef {{ searchDirs: string[], extensions: string[], exclude: string[] }} IndexSettings
 */

/**
 * What the most recent scan skipped because of EXCLUDE. A skipped folder counts
 * once, whatever it contains.
 * @typedef {{ excludedDirs: number, excludedFiles: number }} LastScan
 */

/**
 * Fetches the current index status from the backend.
 * Exposes a refetch function so the caller can refresh after indexing completes.
 * `settings` stays null until the first response is in, `lastScan` until the
 * server has scanned once since it started.
 * @returns {{ indexed: boolean, fileCount: number, indexing: boolean, settings: IndexSettings | null, lastScan: LastScan | null, loading: boolean, refetch: () => Promise<void> }}
 */
export function useIndexStatus() {
  const [state, setState] = useState({
    indexed: false,
    fileCount: 0,
    indexing: false,
    settings: null,
    lastScan: null,
    loading: true,
  })

  const refetch = useCallback(async () => {
    const res = await fetch('/api/status')
    const data = await res.json()
    setState({
      indexed: data.indexed,
      fileCount: data.fileCount,
      indexing: data.indexing === true,
      settings: data.settings ?? null,
      lastScan: data.lastScan ?? null,
      loading: false,
    })
  }, [])

  useEffect(() => {
    refetch()
  }, [refetch])

  return { ...state, refetch }
}
