/*
 * Copyright (c) 2026 by Christian Kellner.
 * Licensed under Apache-2.0 with Commons Clause and Attribution/Naming Clause
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, waitFor, act, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import App from '../App.jsx'

describe('App', () => {
  beforeEach(() => {
    vi.spyOn(globalThis, 'fetch')
    globalThis.EventSource = vi.fn(function () {
      return { onmessage: null, onerror: null, close: vi.fn() }
    })
  })
  afterEach(() => vi.restoreAllMocks())

  it('shows disabled search box and Create Index button when no index', async () => {
    fetch.mockResolvedValue({ ok: true, json: () => Promise.resolve({ indexed: false, fileCount: 0 }) })
    render(<App />)
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /create index/i })).toBeInTheDocument()
    })
    expect(screen.getByRole('searchbox')).toBeDisabled()
  })

  it('shows Re-Index button and active search box when index exists', async () => {
    fetch.mockResolvedValue({ ok: true, json: () => Promise.resolve({ indexed: true, fileCount: 42 }) })
    render(<App />)
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /re-index/i })).toBeInTheDocument()
    })
    expect(screen.getByRole('searchbox')).not.toBeDisabled()
  })

  it('enters indexing state when index button is clicked', async () => {
    const user = userEvent.setup()
    fetch
      .mockResolvedValueOnce({ ok: true, json: () => Promise.resolve({ indexed: false, fileCount: 0 }) })
      .mockResolvedValueOnce({ status: 202, json: () => Promise.resolve({ started: true }) })

    render(<App />)
    await waitFor(() => expect(screen.getByRole('button', { name: /create index/i })).not.toBeDisabled())
    await user.click(screen.getByRole('button', { name: /create index/i }))

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /indexing/i })).toBeDisabled()
    })
  })

  it('does not get stuck in indexing when done event arrives before 202 response', async () => {
    const user = userEvent.setup()

    let messageHandler = null
    const mockES = { close: vi.fn() }
    Object.defineProperty(mockES, 'onmessage', {
      set(fn) {
        messageHandler = fn
      },
      configurable: true,
    })
    globalThis.EventSource = vi.fn(function () {
      return mockES
    })

    fetch
      .mockResolvedValueOnce({ ok: true, json: () => Promise.resolve({ indexed: false, fileCount: 0 }) })
      .mockImplementationOnce(() => {
        // Fire done: true synchronously before this promise resolves (simulates race)
        messageHandler?.({ data: JSON.stringify({ done: true, fileCount: 0 }) })
        return Promise.resolve({ status: 202, json: () => Promise.resolve({ started: true }) })
      })
      .mockResolvedValue({ ok: true, json: () => Promise.resolve({ indexed: true, fileCount: 0 }) })

    render(<App />)
    await waitFor(() => expect(screen.getByRole('button', { name: /create index/i })).not.toBeDisabled())

    await user.click(screen.getByRole('button', { name: /create index/i }))

    // Should end up in ready state — Re-Index button visible and not disabled
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /re-index/i })).toBeInTheDocument()
    })
  })

  it('shows a run that was already in progress when the page loaded', async () => {
    fetch.mockResolvedValue({ ok: true, json: () => Promise.resolve({ indexed: true, fileCount: 3, indexing: true }) })
    render(<App />)
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /indexing/i })).toBeDisabled()
    })
  })

  it('shows progress again for a second run after the first one finished', async () => {
    const user = userEvent.setup()

    let messageHandler = null
    const mockES = { close: vi.fn() }
    Object.defineProperty(mockES, 'onmessage', {
      set(fn) {
        messageHandler = fn
      },
      configurable: true,
    })
    globalThis.EventSource = vi.fn(function () {
      return mockES
    })

    fetch.mockImplementation((url) =>
      Promise.resolve(
        url === '/api/index'
          ? { status: 202, json: () => Promise.resolve({ started: true }) }
          : { ok: true, json: () => Promise.resolve({ indexed: true, fileCount: 1, indexing: false }) },
      ),
    )

    render(<App />)

    // First run: start it, then let the server report that it finished.
    await user.click(await screen.findByRole('button', { name: /re-index/i }))
    await user.click(screen.getByRole('button', { name: /update/i }))
    await waitFor(() => expect(screen.getByRole('button', { name: /indexing/i })).toBeDisabled())
    act(() => messageHandler({ data: JSON.stringify({ done: true, fileCount: 1 }) }))

    // Second run must enter the indexing state as well.
    await user.click(await screen.findByRole('button', { name: /re-index/i }))
    await user.click(screen.getByRole('button', { name: /update/i }))
    await waitFor(() => expect(screen.getByRole('button', { name: /indexing/i })).toBeDisabled())
  })

  it('opens the re-index dialog with the update option focused', async () => {
    const user = userEvent.setup()
    fetch.mockResolvedValue({ ok: true, json: () => Promise.resolve({ indexed: true, fileCount: 1 }) })
    render(<App />)

    await user.click(await screen.findByRole('button', { name: /re-index/i }))

    expect(screen.getByRole('radio', { name: /^update/i })).toHaveFocus()
  })

  it('closes the re-index dialog on Escape without starting a run', async () => {
    const user = userEvent.setup()
    fetch.mockResolvedValue({ ok: true, json: () => Promise.resolve({ indexed: true, fileCount: 1 }) })
    render(<App />)

    await user.click(await screen.findByRole('button', { name: /re-index/i }))
    await user.keyboard('{Escape}')

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(fetch).not.toHaveBeenCalledWith('/api/index', expect.anything())
  })

  it('does not get stuck in indexing when the other run ends before the 409 arrives', async () => {
    const user = userEvent.setup()
    let messageHandler = null
    const mockES = { close: vi.fn() }
    Object.defineProperty(mockES, 'onmessage', {
      set(fn) {
        messageHandler = fn
      },
      configurable: true,
    })
    globalThis.EventSource = vi.fn(function () {
      return mockES
    })
    fetch.mockImplementation((url) => {
      if (url !== '/api/index') {
        return Promise.resolve({ ok: true, json: () => Promise.resolve({ indexed: true, fileCount: 1 }) })
      }
      // A scheduled run was going; it finishes while the refusal is on its way.
      messageHandler?.({ data: JSON.stringify({ done: true, fileCount: 0 }) })
      return Promise.resolve({ status: 409, json: () => Promise.resolve({ error: 'Indexing already in progress' }) })
    })
    render(<App />)

    await user.click(await screen.findByRole('button', { name: /re-index/i }))
    await user.click(screen.getByRole('button', { name: /update/i }))

    expect(await screen.findByRole('button', { name: /re-index/i })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /indexing/i })).not.toBeInTheDocument()
  })

  it('keeps the scan summary that arrives before the server confirmed the start', async () => {
    const user = userEvent.setup()
    let messageHandler = null
    const mockES = { close: vi.fn() }
    Object.defineProperty(mockES, 'onmessage', {
      set(fn) {
        messageHandler = fn
      },
      configurable: true,
    })
    globalThis.EventSource = vi.fn(function () {
      return mockES
    })
    fetch.mockImplementation((url) => {
      if (url !== '/api/index') {
        return Promise.resolve({ ok: true, json: () => Promise.resolve({ indexed: true, fileCount: 1 }) })
      }
      // A small tree is scanned before the 202 has made it back.
      messageHandler?.({ data: JSON.stringify({ summary: true, scanned: 40, total: 3, moved: 0, removed: 0 }) })
      return Promise.resolve({ status: 202, json: () => Promise.resolve({ started: true }) })
    })
    render(<App />)

    await user.click(await screen.findByRole('button', { name: /re-index/i }))
    await user.click(screen.getByRole('button', { name: /update/i }))

    expect(await screen.findByText('3 of 40 files changed')).toBeInTheDocument()
  })

  it('shows in the header how many files are indexed', async () => {
    fetch.mockResolvedValue({ ok: true, json: () => Promise.resolve({ indexed: true, fileCount: 42 }) })
    render(<App />)
    expect(await screen.findByText(/42 files/)).toHaveTextContent('42 files indexed')
  })
})

describe('App index settings', () => {
  const settings = { searchDirs: ['/docs'], extensions: ['.pdf'], exclude: ['_*'] }

  beforeEach(() => {
    vi.spyOn(globalThis, 'fetch')
    globalThis.EventSource = vi.fn(function () {
      return { onmessage: null, onerror: null, close: vi.fn() }
    })
  })
  afterEach(() => vi.restoreAllMocks())

  it('shows the settings in a dialog opened from the header', async () => {
    const user = userEvent.setup()
    fetch.mockResolvedValue({ ok: true, json: () => Promise.resolve({ indexed: true, fileCount: 2, settings }) })
    render(<App />)

    await user.click(await screen.findByRole('button', { name: 'Settings' }))

    const dialog = screen.getByRole('dialog', { name: 'Settings' })
    expect(within(dialog).getByText('/docs')).toBeInTheDocument()
    expect(within(dialog).getByText('.pdf')).toBeInTheDocument()
    expect(within(dialog).getByText('_*')).toBeInTheDocument()

    await user.click(within(dialog).getByRole('button', { name: 'Close' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('shows what the server runs with now, not what it ran with when the page loaded', async () => {
    const user = userEvent.setup()
    // The server was restarted with another EXCLUDE after the page had loaded.
    fetch
      .mockResolvedValueOnce({
        ok: true,
        json: () =>
          Promise.resolve({ indexed: true, fileCount: 2, settings, lastScan: { excludedDirs: 4, excludedFiles: 0 } }),
      })
      .mockResolvedValue({
        ok: true,
        json: () =>
          Promise.resolve({
            indexed: true,
            fileCount: 2,
            settings: { ...settings, exclude: ['Archive/old'] },
            lastScan: null,
          }),
      })
    render(<App />)

    await user.click(await screen.findByRole('button', { name: 'Settings' }))

    const dialog = screen.getByRole('dialog', { name: 'Settings' })
    expect(await within(dialog).findByText('Archive/old')).toBeInTheDocument()
    expect(within(dialog).queryByText('_*')).not.toBeInTheDocument()
    expect(within(dialog).queryByText(/the last run/i)).not.toBeInTheDocument()
  })

  it('tells in the dialog what the last scan skipped', async () => {
    const user = userEvent.setup()
    const lastScan = { excludedDirs: 2, excludedFiles: 1 }
    fetch.mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ indexed: true, fileCount: 2, settings, lastScan }),
    })
    render(<App />)

    await user.click(await screen.findByRole('button', { name: 'Settings' }))

    expect(screen.getByText(/skipped 2 folders and 1 file because of this pattern/i)).toBeInTheDocument()
  })

  it('offers the settings before an index exists', async () => {
    fetch.mockResolvedValue({ ok: true, json: () => Promise.resolve({ indexed: false, fileCount: 0, settings }) })
    render(<App />)
    expect(await screen.findByRole('button', { name: 'Settings' })).toBeInTheDocument()
  })

  it('offers no settings as long as the server has not sent any', async () => {
    fetch.mockResolvedValue({ ok: true, json: () => Promise.resolve({ indexed: true, fileCount: 2 }) })
    render(<App />)
    await screen.findByRole('button', { name: /re-index/i })
    expect(screen.queryByRole('button', { name: 'Settings' })).not.toBeInTheDocument()
  })
})

describe('App, links to a document', () => {
  const file = { path: '/docs/Steuern/bescheid.pdf', filename: 'bescheid.pdf', type: 'pdf' }

  beforeEach(() => {
    globalThis.EventSource = vi.fn(function () {
      return { onmessage: null, onerror: null, close: vi.fn() }
    })
  })
  afterEach(() => {
    vi.restoreAllMocks()
    window.history.replaceState(null, '', '/')
  })

  /** Serves the API with `info` as the answer about the linked file. */
  function mockApi(info) {
    return vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) => {
      if (url.startsWith('/api/file/info')) return info
      if (url.startsWith('/api/search')) return { ok: true, json: async () => [] }
      return { ok: true, json: async () => ({ indexed: true, fileCount: 1 }) }
    })
  }

  it('opens the linked document, and the search for its words behind it', async () => {
    const user = userEvent.setup()
    window.history.replaceState(null, '', `/?file=${encodeURIComponent(file.path)}&q=bescheid`)
    const fetchSpy = mockApi({ ok: true, json: async () => file })
    render(<App />)

    expect(await screen.findByRole('heading', { name: 'bescheid.pdf' })).toBeInTheDocument()
    expect(fetchSpy).toHaveBeenCalledWith(`/api/file/info?path=${encodeURIComponent(file.path)}`)
    expect(new URLSearchParams(window.location.search).get('file')).toBe(file.path)

    await user.click(screen.getByRole('button', { name: /results/i }))
    expect(screen.getByRole('searchbox')).toHaveValue('bescheid')
    expect(window.location.search).toBe('')
  })

  it('says so when the linked document is not in the index', async () => {
    window.history.replaceState(null, '', '/?file=%2Fgone.pdf')
    mockApi({ ok: false, status: 404 })
    render(<App />)
    expect(await screen.findByRole('alert')).toHaveTextContent('The linked document is not in the index: /gone.pdf')
  })
})
