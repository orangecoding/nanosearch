/*
 * Copyright (c) 2026 by Christian Kellner.
 * Licensed under Apache-2.0 with Commons Clause and Attribution/Naming Clause
 */

import { describe, it, expect, vi, afterEach } from 'vitest'
import { useState } from 'react'
import { render, screen, act, waitFor, within, fireEvent } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Dialog } from '../components/Dialog.jsx'
import { DocumentViewer } from '../components/DocumentViewer.jsx'
import { SettingsDialog } from '../components/SettingsDialog.jsx'
import { StatusBanner } from '../components/StatusBanner.jsx'
import { ProgressOverlay } from '../components/ProgressOverlay.jsx'
import { ResultItem } from '../components/ResultItem.jsx'
import { ResultList } from '../components/ResultList.jsx'
import { SearchBox } from '../components/SearchBox.jsx'
import { QueryBuilder } from '../components/QueryBuilder.jsx'

describe('StatusBanner', () => {
  it('renders no-index message', () => {
    render(<StatusBanner />)
    expect(screen.getByText(/no index yet/i)).toBeInTheDocument()
  })
})

describe('SearchBox', () => {
  it('renders with given value', () => {
    render(<SearchBox value="hello" onChange={() => {}} disabled={false} placeholder="Search..." />)
    expect(screen.getByRole('searchbox')).toHaveValue('hello')
  })

  it('calls onChange on input', async () => {
    const user = userEvent.setup()
    const onChange = vi.fn()
    render(<SearchBox value="" onChange={onChange} disabled={false} placeholder="Search..." />)
    await user.type(screen.getByRole('searchbox'), 'x')
    expect(onChange).toHaveBeenCalled()
  })

  it('is disabled when disabled prop is true', () => {
    render(<SearchBox value="" onChange={() => {}} disabled={true} placeholder="No index" />)
    expect(screen.getByRole('searchbox')).toBeDisabled()
  })
})

describe('ProgressOverlay', () => {
  it('shows "Preparing…" when rendered with no progress data', () => {
    render(<ProgressOverlay />)
    expect(screen.getByText('Preparing…')).toBeInTheDocument()
  })

  it('shows "Calculating..." when eta is -1', () => {
    render(<ProgressOverlay file="doc.pdf" processed={1} total={10} percent={10} eta={-1} />)
    expect(screen.getByText(/calculating/i)).toBeInTheDocument()
  })

  it('shows "less than a minute" for eta under 60s', () => {
    render(<ProgressOverlay file="doc.pdf" processed={9} total={10} percent={90} eta={30} />)
    expect(screen.getByText(/less than a minute/i)).toBeInTheDocument()
  })

  it('shows approximate minutes for eta >= 120', () => {
    render(<ProgressOverlay file="doc.pdf" processed={5} total={10} percent={50} eta={240} />)
    expect(screen.getByText(/4 minutes/i)).toBeInTheDocument()
  })

  it('shows file count label', () => {
    render(<ProgressOverlay file="report.pdf" processed={42} total={318} percent={13} eta={-1} />)
    expect(screen.getByText(/42 of 318 files/i)).toBeInTheDocument()
  })

  it('shows the current filename', () => {
    render(<ProgressOverlay file="report.pdf" processed={1} total={10} percent={10} eta={-1} />)
    expect(screen.getByText('report.pdf')).toBeInTheDocument()
  })

  it('reports how much of the scan actually needs indexing', () => {
    render(<ProgressOverlay file="report.pdf" processed={1} total={12} percent={8} eta={-1} scanned={12430} />)
    expect(screen.getByText(/12 of 12430 files changed/i)).toBeInTheDocument()
  })

  it('reports moved and removed files alongside the changed count', () => {
    render(
      <ProgressOverlay
        file="a.pdf"
        processed={1}
        total={2}
        percent={50}
        eta={-1}
        scanned={100}
        moved={3}
        removed={4}
      />,
    )
    expect(screen.getByText(/3 moved/i)).toBeInTheDocument()
    expect(screen.getByText(/4 removed/i)).toBeInTheDocument()
  })

  it('leaves out moved and removed when there were none', () => {
    render(
      <ProgressOverlay
        file="a.pdf"
        processed={1}
        total={2}
        percent={50}
        eta={-1}
        scanned={100}
        moved={0}
        removed={0}
      />,
    )
    expect(screen.queryByText(/moved/i)).not.toBeInTheDocument()
    expect(screen.queryByText(/removed/i)).not.toBeInTheDocument()
  })

  it('says the index is up to date when nothing is dirty', () => {
    render(<ProgressOverlay scanned={12430} total={0} moved={0} removed={0} />)
    expect(screen.getByText(/up to date/i)).toBeInTheDocument()
    expect(screen.queryByText('Preparing…')).not.toBeInTheDocument()
  })

  it('still shows "Preparing…" before the scan summary arrives', () => {
    render(<ProgressOverlay />)
    expect(screen.getByText('Preparing…')).toBeInTheDocument()
  })
})

describe('ResultItem', () => {
  const result = {
    path: '/Volumes/Docs/report.pdf',
    filename: 'report.pdf',
    type: 'pdf',
    snippet: 'this is a <mark>match</mark> here',
  }

  it('renders filename, path, type and snippet', () => {
    render(<ResultItem result={result} focused={false} onClick={() => {}} />)
    expect(screen.getByText('report.pdf')).toBeInTheDocument()
    expect(screen.getByText('/Volumes/Docs/report.pdf')).toBeInTheDocument()
    expect(screen.getByText('pdf')).toBeInTheDocument()
  })

  it('renders the mark tag in snippet HTML', () => {
    const { container } = render(<ResultItem result={result} focused={false} onClick={() => {}} />)
    expect(container.querySelector('mark')).toBeInTheDocument()
  })

  it('applies focused class when focused=true', () => {
    const { container } = render(<ResultItem result={result} focused={true} onClick={() => {}} />)
    expect(container.firstChild).toHaveClass('focused')
  })
})

describe('ResultList', () => {
  const results = [
    { path: '/a.pdf', filename: 'a.pdf', type: 'pdf', snippet: 'alpha' },
    { path: '/b.txt', filename: 'b.txt', type: 'txt', snippet: 'beta' },
    { path: '/c.md', filename: 'c.md', type: 'md', snippet: 'gamma' },
  ]
  const mockOpen = vi.fn().mockResolvedValue(undefined)

  it('renders all result items', () => {
    render(<ResultList results={results} onOpen={mockOpen} />)
    expect(screen.getByText('a.pdf')).toBeInTheDocument()
    expect(screen.getByText('b.txt')).toBeInTheDocument()
  })

  it('shows "No results found." for empty list', () => {
    render(<ResultList results={[]} onOpen={mockOpen} />)
    expect(screen.getByText(/no results found/i)).toBeInTheDocument()
  })

  it('navigates with arrow keys and opens with Enter', async () => {
    const user = userEvent.setup()
    render(<ResultList results={results} onOpen={mockOpen} />)
    const list = screen.getByRole('list')
    act(() => list.focus()) // focus auto-highlights index 0
    await user.keyboard('{ArrowDown}') // moves to index 1
    await user.keyboard('{Enter}')
    expect(mockOpen).toHaveBeenCalledWith(results[1])
  })
})

describe('DocumentViewer', () => {
  const pdfResult = { path: '/docs/report.pdf', filename: 'report.pdf', type: 'pdf', snippet: '...' }
  const imageResult = { path: '/docs/photo.jpg', filename: 'photo.jpg', type: 'image', snippet: '...' }
  const docxResult = { path: '/docs/contract.docx', filename: 'contract.docx', type: 'docx', snippet: '...' }
  const mdResult = { path: '/docs/README.md', filename: 'README.md', type: 'md', snippet: '...' }

  it('renders back button, filename, and type badge', () => {
    render(<DocumentViewer result={pdfResult} onBack={() => {}} />)
    expect(screen.getByText('← Results')).toBeInTheDocument()
    expect(screen.getByText('report.pdf')).toBeInTheDocument()
    expect(screen.getByText('pdf')).toBeInTheDocument()
  })

  it('calls onBack when back button is clicked', async () => {
    const user = userEvent.setup()
    const onBack = vi.fn()
    render(<DocumentViewer result={pdfResult} onBack={onBack} />)
    await user.click(screen.getByText('← Results'))
    expect(onBack).toHaveBeenCalled()
  })

  it('renders embed tag for pdf type', () => {
    const { container } = render(<DocumentViewer result={pdfResult} onBack={() => {}} />)
    const embed = container.querySelector('embed')
    expect(embed).toBeInTheDocument()
    expect(embed.getAttribute('type')).toBe('application/pdf')
    expect(embed.getAttribute('src')).toContain(encodeURIComponent('/docs/report.pdf'))
  })

  it('renders img tag for image type', () => {
    const { container } = render(<DocumentViewer result={imageResult} onBack={() => {}} />)
    const img = container.querySelector('img')
    expect(img).toBeInTheDocument()
    expect(img.getAttribute('src')).toContain(encodeURIComponent('/docs/photo.jpg'))
  })

  it('renders "Cannot be rendered" notice and Copy button for unrenderable types', () => {
    render(<DocumentViewer result={docxResult} onBack={() => {}} />)
    expect(screen.getByText('Cannot be rendered')).toBeInTheDocument()
    expect(screen.getByText('Copy')).toBeInTheDocument()
    expect(screen.getByText('/docs/contract.docx')).toBeInTheDocument()
  })

  it('renders a Download link in the header for every file type', () => {
    render(<DocumentViewer result={pdfResult} onBack={() => {}} />)
    const link = screen.getByRole('link', { name: /download/i })
    expect(link).toBeInTheDocument()
    expect(link.getAttribute('download')).toBe('report.pdf')
    expect(link.getAttribute('href')).toContain(encodeURIComponent('/docs/report.pdf'))
  })

  const htmlResult = { path: '/docs/page.html', filename: 'page.html', type: 'html', snippet: '...' }

  it('renders sandboxed iframe for html type', () => {
    const { container } = render(<DocumentViewer result={htmlResult} onBack={() => {}} />)
    const iframe = container.querySelector('iframe')
    expect(iframe).toBeInTheDocument()
    expect(iframe.getAttribute('src')).toContain(encodeURIComponent('/docs/page.html'))
    expect(iframe.getAttribute('sandbox')).toBe('')
  })

  it('shows Loading… then renders markdown heading after fetch', async () => {
    globalThis.fetch = vi.fn().mockResolvedValue({
      text: () => Promise.resolve('# Hello World'),
    })
    render(<DocumentViewer result={mdResult} onBack={() => {}} />)
    expect(screen.getByText('Loading…')).toBeInTheDocument()
    const heading = await screen.findByRole('heading', { name: 'Hello World' })
    expect(heading).toBeInTheDocument()
  })

  const csvResult = { path: '/docs/data.csv', filename: 'data.csv', type: 'txt', snippet: '...' }

  it('fetches and renders plain text in a pre element for text types (e.g. csv)', async () => {
    globalThis.fetch = vi.fn().mockResolvedValue({
      text: () => Promise.resolve('a,b\n1,2'),
    })
    const { container } = render(<DocumentViewer result={csvResult} onBack={() => {}} />)
    expect(screen.getByText('Loading…')).toBeInTheDocument()
    await waitFor(() => expect(container.querySelector('pre')).toBeInTheDocument())
    expect(container.querySelector('pre').textContent).toBe('a,b\n1,2')
  })
})

describe('DocumentViewer markdown from untrusted files', () => {
  const mdResult = { path: '/docs/notes.md', filename: 'notes.md', type: 'md', snippet: '...' }

  afterEach(() => vi.restoreAllMocks())

  /**
   * Renders the viewer for a Markdown file with the given source.
   * @param {string} source
   * @returns {Promise<HTMLElement>} The rendered markdown container.
   */
  async function renderMarkdown(source) {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue({ text: () => Promise.resolve(source) })
    const { container } = render(<DocumentViewer result={mdResult} onBack={() => {}} />)
    await waitFor(() => expect(container.querySelector('.doc-viewer-markdown')).toBeInTheDocument())
    return container.querySelector('.doc-viewer-markdown')
  }

  it('shows embedded HTML as text instead of turning it into elements', async () => {
    const body = await renderMarkdown('# Title\n\n<img src=x onerror="alert(1)">\n\ntext <script>alert(2)</script> end')

    expect(body.querySelector('h1')).toHaveTextContent('Title')
    expect(body.querySelector('img')).toBeNull()
    expect(body.querySelector('script')).toBeNull()
    expect(body).toHaveTextContent('<img src=x onerror="alert(1)">')
  })

  it('drops link targets with a script scheme and keeps ordinary ones', async () => {
    const body = await renderMarkdown(
      '[bad](javascript:alert(1)) [sneaky](<JaVa\tScript:alert(1)>) [ok](https://example.com/a)',
    )

    const hrefs = [...body.querySelectorAll('a')].map((a) => a.getAttribute('href'))
    expect(hrefs).toEqual(['', '', 'https://example.com/a'])
  })
})

describe('QueryBuilder', () => {
  /**
   * Types into the first condition and returns the FTS expression it emits.
   * @param {string} text
   * @returns {Promise<string>}
   */
  async function expressionFor(text) {
    const onSearch = vi.fn()
    const user = userEvent.setup()
    render(<QueryBuilder onSearch={onSearch} />)
    await user.type(screen.getByPlaceholderText(/word to include/i), text)
    await waitFor(() => expect(onSearch).toHaveBeenLastCalledWith(expect.stringContaining('"')))
    return onSearch.mock.calls.at(-1)[0]
  }

  it('quotes a term so punctuation cannot break the FTS query', async () => {
    expect(await expressionFor('invoice.pdf')).toBe('"invoice.pdf"*')
  })

  it('quotes operator words instead of passing them on as FTS syntax', async () => {
    expect(await expressionFor('rock AND roll')).toBe('("rock"* AND "AND"* AND "roll"*)')
  })

  /**
   * Fills the builder row by row and returns the last FTS expression it emits.
   * @param {Array<{ mode: 'include'|'exclude', text: string, or?: boolean }>} rows
   * @returns {Promise<string>}
   */
  async function expressionForRows(rows) {
    const onSearch = vi.fn()
    const user = userEvent.setup()
    render(<QueryBuilder onSearch={onSearch} />)
    for (const [i, row] of rows.entries()) {
      if (i > 0)
        await user.click(screen.getByRole('button', { name: row.mode === 'include' ? 'Add word' : 'Exclude word' }))
      if (row.or) {
        const joins = screen.getAllByRole('button', { name: 'OR' })
        await user.click(joins.at(-1))
      }
      const inputs = screen.getAllByRole('textbox')
      await user.type(inputs.at(-1), row.text)
    }
    await waitFor(() => expect(onSearch).toHaveBeenLastCalledWith(expect.stringContaining(rows.at(-1).text)))
    return onSearch.mock.calls.at(-1)[0]
  }

  it('excludes with NOT, since FTS5 rejects AND NOT', async () => {
    const expression = await expressionForRows([
      { mode: 'include', text: 'invoice' },
      { mode: 'exclude', text: 'draft' },
    ])
    expect(expression).toBe('"invoice"* NOT "draft"*')
  })

  it('applies an exclusion to every included word, also across OR', async () => {
    const expression = await expressionForRows([
      { mode: 'include', text: 'invoice' },
      { mode: 'include', text: 'receipt', or: true },
      { mode: 'exclude', text: 'draft' },
    ])
    expect(expression).toBe('("invoice"* OR "receipt"*) NOT "draft"*')
  })
})

describe('Dialog', () => {
  /**
   * Renders the shell around one paragraph.
   * @param {() => void} [onClose]
   */
  function renderDialog(onClose = () => {}) {
    render(
      <Dialog title="Index settings" subtitle="What gets indexed." onClose={onClose}>
        <p>Body text</p>
      </Dialog>,
    )
  }

  it('is named by its title and described by its subtitle', () => {
    renderDialog()
    expect(screen.getByRole('dialog', { name: 'Index settings' })).toHaveAccessibleDescription('What gets indexed.')
  })

  it('puts the focus on the close button when nothing else asks for it', () => {
    renderDialog()
    expect(screen.getByRole('button', { name: 'Close' })).toHaveFocus()
  })

  it('puts the focus on the element marked data-autofocus', () => {
    render(
      <Dialog title="Pick one" subtitle="Two fields." onClose={() => {}}>
        <input aria-label="First field" />
        <input aria-label="Second field" data-autofocus />
      </Dialog>,
    )
    expect(screen.getByRole('textbox', { name: 'Second field' })).toHaveFocus()
  })

  it('closes through the close button', async () => {
    const user = userEvent.setup()
    const onClose = vi.fn()
    renderDialog(onClose)
    await user.click(screen.getByRole('button', { name: 'Close' }))
    expect(onClose).toHaveBeenCalledOnce()
  })

  it('asks to close once per Escape, also while the owner keeps it open', async () => {
    const user = userEvent.setup()
    // A mock that does not unmount the dialog, so the browser's own `cancel`
    // still reaches it after the key press.
    const onClose = vi.fn()
    renderDialog(onClose)
    await user.keyboard('{Escape}')
    expect(onClose).toHaveBeenCalledOnce()
  })

  describe('handing the focus back', () => {
    /** A button that opens the dialog, and a dialog that goes away on close. */
    function Opener() {
      const [open, setOpen] = useState(false)
      return (
        <>
          <button type="button" onClick={() => setOpen(true)}>
            Open settings
          </button>
          {open && (
            <Dialog title="Index settings" subtitle="What gets indexed." onClose={() => setOpen(false)}>
              <p>Body text</p>
            </Dialog>
          )}
        </>
      )
    }

    it.each([
      ['the close button', (user) => user.click(screen.getByRole('button', { name: 'Close' }))],
      ['Escape', (user) => user.keyboard('{Escape}')],
    ])('returns the focus to the button that opened it after closing through %s', async (_, close) => {
      const user = userEvent.setup()
      render(<Opener />)
      await user.click(screen.getByRole('button', { name: 'Open settings' }))
      expect(screen.getByRole('dialog')).toBeInTheDocument()

      await close(user)

      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Open settings' })).toHaveFocus()
    })
  })

  it('closes on a click on the backdrop, not on a click inside the panel', async () => {
    const user = userEvent.setup()
    const onClose = vi.fn()
    renderDialog(onClose)
    await user.click(screen.getByText('Body text'))
    expect(onClose).not.toHaveBeenCalled()
    // A click on the backdrop reports the dialog element itself as its target.
    await user.click(screen.getByRole('dialog'))
    expect(onClose).toHaveBeenCalledOnce()
  })

  it('stays open when a text selection started in the panel ends on the backdrop', async () => {
    const user = userEvent.setup()
    const onClose = vi.fn()
    renderDialog(onClose)
    // Press on the text, drag past the edge of the panel, let go over the backdrop.
    await user.pointer([
      { keys: '[MouseLeft>]', target: screen.getByText('Body text') },
      { target: screen.getByRole('dialog') },
      { keys: '[/MouseLeft]' },
    ])
    expect(onClose).not.toHaveBeenCalled()
  })

  it('stays open when a press on the backdrop is let go inside the panel', async () => {
    const user = userEvent.setup()
    const onClose = vi.fn()
    renderDialog(onClose)
    await user.pointer([
      { keys: '[MouseLeft>]', target: screen.getByRole('dialog') },
      { target: screen.getByText('Body text') },
      { keys: '[/MouseLeft]' },
    ])
    expect(onClose).not.toHaveBeenCalled()
  })

  it('stays open when the second click of a double-click on its opener lands on the backdrop', () => {
    const onClose = vi.fn()
    renderDialog(onClose)
    // The first click opened the dialog; the second one now hits the backdrop.
    const dialog = screen.getByRole('dialog')
    fireEvent.mouseDown(dialog, { detail: 2 })
    fireEvent.mouseUp(dialog, { detail: 2 })
    fireEvent.click(dialog, { detail: 2 })
    expect(onClose).not.toHaveBeenCalled()
  })
})

describe('SettingsDialog', () => {
  afterEach(() => vi.restoreAllMocks())

  const settings = {
    searchDirs: ['/volume1/documents', '/volume1/scans'],
    extensions: ['.pdf', '.docx'],
    exclude: ['_*', 'Archive/old'],
  }

  /**
   * The values shown in the list under the given heading.
   * @param {string} name
   * @returns {string[]}
   */
  function valuesOf(name) {
    return within(screen.getByRole('list', { name }))
      .getAllByRole('listitem')
      .map((item) => item.textContent)
  }

  it('lists folders, file types and exclude patterns under their own heading', () => {
    render(<SettingsDialog settings={settings} onClose={() => {}} />)
    expect(valuesOf('Folders')).toEqual(['/volume1/documents', '/volume1/scans'])
    expect(valuesOf('File types')).toEqual(['.pdf', '.docx'])
    expect(valuesOf('Excluded')).toEqual(['_*', 'Archive/old'])
  })

  it('shows a value that is configured twice as often as it is configured', () => {
    // The configuration is not deduplicated, so values cannot serve as React keys.
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {})
    render(<SettingsDialog settings={{ ...settings, extensions: ['.pdf', '.pdf'] }} onClose={() => {}} />)
    expect(valuesOf('File types')).toEqual(['.pdf', '.pdf'])
    expect(errors).not.toHaveBeenCalled()
  })

  it.each([
    ['searchDirs', /no folders configured, so nothing is indexed/i],
    ['extensions', /no file types configured, so nothing is indexed/i],
    ['exclude', /no exclude patterns configured/i],
  ])('says what an empty %s list means', (field, message) => {
    render(<SettingsDialog settings={{ ...settings, [field]: [] }} onClose={() => {}} />)
    expect(screen.getByText(message)).toBeInTheDocument()
  })

  it('shows no such hint for a list that has entries', () => {
    render(<SettingsDialog settings={settings} onClose={() => {}} />)
    expect(screen.queryByText(/so nothing is indexed|no exclude patterns/i)).not.toBeInTheDocument()
  })

  it('mentions the hidden folders even when nothing is excluded', () => {
    render(<SettingsDialog settings={{ ...settings, exclude: [] }} onClose={() => {}} />)
    expect(screen.getByText(/hidden folders/i)).toBeInTheDocument()
  })

  it('closes through the close button', async () => {
    const user = userEvent.setup()
    const onClose = vi.fn()
    render(<SettingsDialog settings={settings} onClose={onClose} />)
    await user.click(screen.getByRole('button', { name: 'Close' }))
    expect(onClose).toHaveBeenCalledOnce()
  })

  describe('what the last scan skipped', () => {
    const folderNote = ' A skipped folder counts once, whatever is inside it.'

    it.each([
      [3, 12, `The last run skipped 3 folders and 12 files because of these patterns.${folderNote}`],
      [1, 1, `The last run skipped 1 folder and 1 file because of these patterns.${folderNote}`],
      [2, 0, `The last run skipped 2 folders because of these patterns.${folderNote}`],
      [0, 5, 'The last run skipped 5 files because of these patterns.'],
      [0, 0, 'The last run skipped nothing because of these patterns.'],
    ])('puts %i folders and %i files into words', (excludedDirs, excludedFiles, sentence) => {
      render(<SettingsDialog settings={settings} lastScan={{ excludedDirs, excludedFiles }} onClose={() => {}} />)
      expect(screen.getByText(sentence)).toBeInTheDocument()
    })

    it.each([
      ['The last run skipped 2 files because of this pattern.', { excludedDirs: 0, excludedFiles: 2 }],
      ['The last run skipped nothing because of this pattern.', { excludedDirs: 0, excludedFiles: 0 }],
    ])('with a single pattern configured it says "%s"', (sentence, lastScan) => {
      render(<SettingsDialog settings={{ ...settings, exclude: ['_*'] }} lastScan={lastScan} onClose={() => {}} />)
      expect(screen.getByText(sentence)).toBeInTheDocument()
    })

    it('groups the digits of a large count the way the file count in the header does', () => {
      render(
        <SettingsDialog settings={settings} lastScan={{ excludedDirs: 0, excludedFiles: 12430 }} onClose={() => {}} />,
      )
      const files = (12430).toLocaleString()
      expect(screen.getByText(`The last run skipped ${files} files because of these patterns.`)).toBeInTheDocument()
    })

    it('says nothing about a run as long as the server has not scanned', () => {
      render(<SettingsDialog settings={settings} lastScan={null} onClose={() => {}} />)
      expect(screen.queryByText(/the last run/i)).not.toBeInTheDocument()
    })

    it('says nothing about a run when no pattern is configured', () => {
      render(
        <SettingsDialog
          settings={{ ...settings, exclude: [] }}
          lastScan={{ excludedDirs: 0, excludedFiles: 0 }}
          onClose={() => {}}
        />,
      )
      expect(screen.queryByText(/the last run/i)).not.toBeInTheDocument()
    })
  })
})

describe('SettingsDialog, MCP tab', () => {
  const settings = { searchDirs: ['/docs'], extensions: ['.pdf'], exclude: [] }
  const token = 'ns_mcp_abcdefghijklmnopqrstuvwxyz0123456789ABCDEFG'
  const tools = [
    { name: 'search_documents', title: 'Search documents', summary: 'Searches.', enabled: true },
    { name: 'read_document', title: 'Read document', summary: 'Reads.', enabled: true },
  ]

  afterEach(() => vi.restoreAllMocks())

  /** Answers the MCP settings API like the backend does and records every call. */
  function mockApi(status = { token, tools }) {
    let current = status
    return vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init = {}) => {
      if (url === '/api/mcp/token') current = { ...current, token: 'ns_mcp_rotatedrotatedrotatedrotatedrotated1234' }
      const toolMatch = /^\/api\/mcp\/tools\/(\w+)$/.exec(url)
      if (toolMatch) {
        const { enabled } = JSON.parse(init.body)
        current = { ...current, tools: current.tools.map((t) => (t.name === toolMatch[1] ? { ...t, enabled } : t)) }
      }
      return { ok: true, json: async () => current }
    })
  }

  async function openMcpTab(user) {
    render(<SettingsDialog settings={settings} onClose={() => {}} />)
    await user.click(screen.getByRole('tab', { name: 'MCP' }))
    return screen.findByRole('switch', { name: /search documents/i })
  }

  it('opens on the index tab and loads nothing for MCP until its tab is picked', () => {
    const fetchSpy = mockApi()
    render(<SettingsDialog settings={settings} onClose={() => {}} />)
    expect(screen.getByRole('tab', { name: 'Index' })).toHaveAttribute('aria-selected', 'true')
    expect(fetchSpy.mock.calls.filter(([url]) => String(url).startsWith('/api/mcp'))).toEqual([])
  })

  it('moves between the tabs with the arrow keys', async () => {
    const user = userEvent.setup()
    mockApi()
    render(<SettingsDialog settings={settings} onClose={() => {}} />)
    screen.getByRole('tab', { name: 'Index' }).focus()
    await user.keyboard('{ArrowRight}')
    expect(screen.getByRole('tab', { name: 'MCP' })).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByRole('tab', { name: 'MCP' })).toHaveFocus()
  })

  it('shows the Claude Code command with the token hidden and copies it with the token', async () => {
    const user = userEvent.setup()
    mockApi()
    await openMcpTab(user)
    const command = screen.getByText(/claude mcp add/)
    expect(command).toHaveTextContent(`${window.location.origin}/mcp`)
    expect(command).not.toHaveTextContent(token)

    await user.click(screen.getByRole('button', { name: 'Copy command' }))
    expect(await navigator.clipboard.readText()).toBe(
      `claude mcp add --transport http --scope user nanosearch ${window.location.origin}/mcp --header "Authorization: Bearer ${token}"`,
    )
  })

  it('copies the real token without the Clipboard API, from inside the open dialog', async () => {
    // Over plain http on a LAN address there is no Clipboard API. The fallback
    // has to select its text inside the modal dialog: everything outside it is
    // inert, and a copy from there takes whatever the page has selected.
    const user = userEvent.setup()
    mockApi()
    await openMcpTab(user)
    vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValue(new Error('not allowed'))
    const copied = []
    document.execCommand = vi.fn(() => {
      const area = document.activeElement
      copied.push({ inDialog: area.closest('dialog') !== null, text: area.value })
      return true
    })

    try {
      await user.click(screen.getByRole('button', { name: 'Copy token' }))
      expect(copied).toEqual([{ inDialog: true, text: token }])
      expect(screen.getByRole('button', { name: 'Copied: token' })).toHaveFocus()
    } finally {
      // jsdom has no execCommand of its own.
      delete document.execCommand
    }
  })

  it('shows the token on request', async () => {
    const user = userEvent.setup()
    mockApi()
    await openMcpTab(user)
    await user.click(screen.getByRole('button', { name: 'Show' }))
    expect(screen.getByText(token)).toBeInTheDocument()
  })

  it('switches a tool off through the API', async () => {
    const user = userEvent.setup()
    const fetchSpy = mockApi()
    const toggle = await openMcpTab(user)
    expect(toggle).toBeChecked()
    await user.click(toggle)
    expect(fetchSpy).toHaveBeenCalledWith(
      '/api/mcp/tools/search_documents',
      expect.objectContaining({ method: 'PUT', body: JSON.stringify({ enabled: false }) }),
    )
    await waitFor(() => expect(screen.getByRole('switch', { name: /search documents/i })).not.toBeChecked())
  })

  it('rotates the token only after a confirmation', async () => {
    const user = userEvent.setup()
    const fetchSpy = mockApi()
    await openMcpTab(user)
    await user.click(screen.getByRole('button', { name: 'Rotate' }))
    expect(fetchSpy).not.toHaveBeenCalledWith('/api/mcp/token', expect.anything())
    expect(screen.getByText(/stops working at once/)).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Rotate token' }))
    expect(fetchSpy).toHaveBeenCalledWith('/api/mcp/token', expect.objectContaining({ method: 'POST' }))
    await user.click(screen.getByRole('button', { name: 'Show' }))
    expect(await screen.findByText('ns_mcp_rotatedrotatedrotatedrotatedrotated1234')).toBeInTheDocument()
  })

  it('says so when the settings cannot be loaded', async () => {
    const user = userEvent.setup()
    vi.spyOn(globalThis, 'fetch').mockResolvedValue({ ok: false, status: 500 })
    render(<SettingsDialog settings={settings} onClose={() => {}} />)
    await user.click(screen.getByRole('tab', { name: 'MCP' }))
    expect(await screen.findByText(/could not be loaded/)).toBeInTheDocument()
  })
})
