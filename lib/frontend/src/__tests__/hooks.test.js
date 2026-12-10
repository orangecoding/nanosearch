/*
 * Copyright (c) 2026 by Christian Kellner.
 * Licensed under Apache-2.0 with Commons Clause and Attribution/Naming Clause
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { renderHook, waitFor, act } from '@testing-library/react'
import { useIndexStatus } from '../hooks/useIndexStatus.js'
import { useSearch } from '../hooks/useSearch.js'
import { useSSE } from '../hooks/useSSE.js'

describe('useIndexStatus', () => {
  beforeEach(() => {
    vi.spyOn(globalThis, 'fetch')
  })
  afterEach(() => vi.restoreAllMocks())

  it('starts in loading state', () => {
    fetch.mockReturnValue(new Promise(() => {}))
    const { result } = renderHook(() => useIndexStatus())
    expect(result.current.loading).toBe(true)
  })

  it('sets indexed and fileCount from API response', async () => {
    fetch.mockResolvedValue({ ok: true, json: () => Promise.resolve({ indexed: true, fileCount: 42 }) })
    const { result } = renderHook(() => useIndexStatus())
    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(result.current.indexed).toBe(true)
    expect(result.current.fileCount).toBe(42)
  })

  it('refetch re-fetches the status', async () => {
    fetch
      .mockResolvedValueOnce({ ok: true, json: () => Promise.resolve({ indexed: false, fileCount: 0 }) })
      .mockResolvedValueOnce({ ok: true, json: () => Promise.resolve({ indexed: true, fileCount: 5 }) })

    const { result } = renderHook(() => useIndexStatus())
    await waitFor(() => expect(result.current.loading).toBe(false))

    await act(async () => result.current.refetch())
    expect(result.current.fileCount).toBe(5)
  })

  it('passes the index settings through', async () => {
    const settings = { searchDirs: ['/docs'], extensions: ['.pdf'], exclude: ['_*'] }
    fetch.mockResolvedValue({ ok: true, json: () => Promise.resolve({ indexed: true, fileCount: 1, settings }) })
    const { result } = renderHook(() => useIndexStatus())
    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(result.current.settings).toEqual({ searchDirs: ['/docs'], extensions: ['.pdf'], exclude: ['_*'] })
  })

  it('has no settings when the response carries none', async () => {
    fetch.mockResolvedValue({ ok: true, json: () => Promise.resolve({ indexed: true, fileCount: 1 }) })
    const { result } = renderHook(() => useIndexStatus())
    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(result.current.settings).toBeNull()
  })

  it('passes on what the last scan skipped', async () => {
    const lastScan = { excludedDirs: 2, excludedFiles: 5 }
    fetch.mockResolvedValue({ ok: true, json: () => Promise.resolve({ indexed: true, fileCount: 1, lastScan }) })
    const { result } = renderHook(() => useIndexStatus())
    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(result.current.lastScan).toEqual({ excludedDirs: 2, excludedFiles: 5 })
  })

  it('knows of no last scan when the response carries none', async () => {
    fetch.mockResolvedValue({ ok: true, json: () => Promise.resolve({ indexed: true, fileCount: 1 }) })
    const { result } = renderHook(() => useIndexStatus())
    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(result.current.lastScan).toBeNull()
  })

  it('keeps the status it has when the server answers with an error', async () => {
    fetch
      .mockResolvedValueOnce({ ok: true, json: () => Promise.resolve({ indexed: true, fileCount: 3 }) })
      .mockResolvedValueOnce({
        ok: false,
        status: 500,
        json: () => Promise.resolve({ statusCode: 500, error: 'Internal Server Error' }),
      })
    const { result } = renderHook(() => useIndexStatus())
    await waitFor(() => expect(result.current.loading).toBe(false))

    await act(async () => result.current.refetch())

    expect(result.current.fileCount).toBe(3)
    expect(result.current.indexed).toBe(true)
  })

  it('asks again on its own after the status could not be read', async () => {
    vi.useFakeTimers()
    try {
      fetch
        // What the dev proxy answers while the backend restarts.
        .mockResolvedValueOnce({
          ok: false,
          status: 502,
          json: () => Promise.reject(new SyntaxError('Unexpected end of JSON input')),
        })
        .mockResolvedValue({ ok: true, json: () => Promise.resolve({ indexed: true, fileCount: 7 }) })
      const { result } = renderHook(() => useIndexStatus())

      await act(async () => vi.advanceTimersByTimeAsync(10_000))

      expect(result.current.loading).toBe(false)
      expect(result.current.fileCount).toBe(7)
    } finally {
      vi.useRealTimers()
    }
  })

  it('keeps the answer to the newest request when an older one arrives late', async () => {
    let answerFirst
    fetch
      .mockImplementationOnce(() => new Promise((resolve) => (answerFirst = resolve)))
      .mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve({ indexed: true, fileCount: 2, indexing: false }),
      })
    const { result } = renderHook(() => useIndexStatus())

    await act(async () => result.current.refetch())
    expect(result.current.fileCount).toBe(2)

    // The first request, sent on mount while a run was going, comes back last.
    await act(async () =>
      answerFirst({ ok: true, json: () => Promise.resolve({ indexed: true, fileCount: 1, indexing: true }) }),
    )

    expect(result.current.fileCount).toBe(2)
    expect(result.current.indexing).toBe(false)
  })
})

describe('useSearch', () => {
  beforeEach(() => {
    vi.spyOn(globalThis, 'fetch')
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.restoreAllMocks()
    vi.useRealTimers()
  })

  it('does not fetch for empty query', async () => {
    const { result } = renderHook(() => useSearch())
    act(() => result.current.setQuery(''))
    vi.advanceTimersByTime(400)
    expect(fetch).not.toHaveBeenCalled()
    expect(result.current.results).toEqual([])
  })

  it('clears results when query is cleared', async () => {
    fetch.mockResolvedValue({
      json: () => Promise.resolve([{ path: '/a.txt', filename: 'a.txt', type: 'txt', snippet: 'x' }]),
    })
    const { result } = renderHook(() => useSearch())

    act(() => result.current.setQuery('hello'))
    vi.advanceTimersByTime(350)
    await waitFor(() => expect(result.current.results).toHaveLength(1))

    act(() => result.current.setQuery(''))
    vi.advanceTimersByTime(350)
    expect(result.current.results).toEqual([])
  })

  it('debounces requests by 300ms', async () => {
    fetch.mockResolvedValue({ ok: true, json: () => Promise.resolve([]) })
    const { result } = renderHook(() => useSearch())

    act(() => result.current.setQuery('hello'))
    vi.advanceTimersByTime(200)
    expect(fetch).not.toHaveBeenCalled()

    vi.advanceTimersByTime(150)
    await waitFor(() => expect(fetch).toHaveBeenCalledOnce())
    expect(fetch).toHaveBeenCalledWith('/api/search?q=hello&exact=false')
  })
})

describe('useSearch with overlapping requests', () => {
  afterEach(() => vi.restoreAllMocks())

  it('ignores a slow response that arrives after a newer one', async () => {
    const pending = []
    vi.spyOn(globalThis, 'fetch').mockImplementation(() => new Promise((resolve) => pending.push(resolve)))
    const respond = (resolve, path) => resolve({ ok: true, json: () => Promise.resolve([{ path }]) })
    const { result } = renderHook(() => useSearch())

    act(() => {
      result.current.searchRaw('"old"*')
      result.current.searchRaw('"new"*')
    })
    await act(async () => respond(pending[1], '/new.txt'))
    await act(async () => respond(pending[0], '/old.txt'))

    expect(result.current.results).toEqual([{ path: '/new.txt' }])
  })

  it('shows no results instead of throwing when the request fails', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('offline'))
    const { result } = renderHook(() => useSearch())

    await act(async () => result.current.searchRaw('"x"*'))

    expect(result.current.results).toEqual([])
  })
})

describe('useSSE', () => {
  it('connect creates an EventSource and calls onEvent for each message', () => {
    let messageHandler
    const mockES = { onmessage: null, close: vi.fn() }
    globalThis.EventSource = vi.fn(function () {
      Object.defineProperty(mockES, 'onmessage', {
        set(fn) {
          messageHandler = fn
        },
        get() {
          return messageHandler
        },
        configurable: true,
      })
      return mockES
    })

    const onEvent = vi.fn()
    const { result } = renderHook(() => useSSE(onEvent))

    act(() => result.current.connect())

    const fakeEvent = { data: JSON.stringify({ processed: 1, total: 10, percent: 10, eta: -1 }) }
    act(() => messageHandler(fakeEvent))

    expect(onEvent).toHaveBeenCalledWith({ processed: 1, total: 10, percent: 10, eta: -1 })
  })
})
