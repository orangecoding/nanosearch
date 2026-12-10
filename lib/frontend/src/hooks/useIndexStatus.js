/*
 * Copyright (c) 2026 by Christian Kellner.
 * Licensed under Apache-2.0 with Commons Clause and Attribution/Naming Clause
 */

import { useState, useCallback, useEffect, useRef } from 'react'

/** How long to wait before asking again when the status could not be read. */
const RETRY_MS = 3000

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
 * server has scanned once since it started. An answer that cannot be read
 * leaves the state as it is and is asked for again a moment later.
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

  // Only the newest request may set the state: an older answer can arrive later,
  // e.g. the one from page load that still says a run is going.
  const latest = useRef(0)
  const retryTimer = useRef(null)

  const refetch = useCallback(async function load() {
    const ticket = ++latest.current
    clearTimeout(retryTimer.current)
    try {
      const res = await fetch('/api/status')
      if (!res.ok) throw new Error(`GET /api/status answered ${res.status}`)
      const data = await res.json()
      if (ticket !== latest.current) return
      setState({
        indexed: data.indexed,
        fileCount: data.fileCount,
        indexing: data.indexing === true,
        settings: data.settings ?? null,
        lastScan: data.lastScan ?? null,
        loading: false,
      })
    } catch {
      // The server is restarting, or a proxy in front of it answers in its place.
      if (ticket === latest.current) retryTimer.current = setTimeout(load, RETRY_MS)
    }
  }, [])

  useEffect(() => {
    refetch()
    return () => {
      // Nothing that is still on its way may land, and no retry is left behind.
      latest.current++
      clearTimeout(retryTimer.current)
    }
  }, [refetch])

  return { ...state, refetch }
}
