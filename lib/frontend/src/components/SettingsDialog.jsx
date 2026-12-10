/*
 * Copyright (c) 2026 by Christian Kellner.
 * Licensed under Apache-2.0 with Commons Clause and Attribution/Naming Clause
 */

import { useId, useRef, useState } from 'react'
import { Dialog } from './Dialog.jsx'
import { McpSettings } from './McpSettings.jsx'

/**
 * One group of configured values, or a sentence saying what it means to have none.
 * @param {{ label: string, variable: string, items: string[], empty: string, children?: import('react').ReactNode }} props
 */
function SettingsGroup({ label, variable, items, empty, children }) {
  const headingId = useId()
  return (
    <section className="settings-group">
      <div className="settings-group-head">
        <h3 id={headingId} className="eyebrow">
          {label}
        </h3>
        <code>{variable}</code>
      </div>
      {items.length > 0 ? (
        <ul className="settings-list" role="list" aria-labelledby={headingId}>
          {/* The configuration is not deduplicated, so only the position is a safe key. */}
          {items.map((item, index) => (
            <li key={index}>
              <code>{item}</code>
            </li>
          ))}
        </ul>
      ) : (
        <p className="settings-note">{empty}</p>
      )}
      {children}
    </section>
  )
}

/**
 * A number with its noun: "1 folder", "12,430 files".
 * @param {number} n
 * @param {string} noun
 * @returns {string}
 */
function countOf(n, noun) {
  return `${n.toLocaleString()} ${noun}${n === 1 ? '' : 's'}`
}

/**
 * Puts into words what the last scan skipped because of the exclude patterns.
 * "Skipped because of", never "matched": a hidden folder or a file type that is
 * not indexed is left out anyway and does not count, whatever the patterns say.
 * @param {import('../hooks/useIndexStatus.js').LastScan} lastScan
 * @param {number} patternCount - How many patterns are configured, at least one.
 * @returns {string}
 */
function skippedSentence({ excludedDirs, excludedFiles }, patternCount) {
  const patterns = patternCount === 1 ? 'this pattern' : 'these patterns'
  const skipped = [
    excludedDirs > 0 && countOf(excludedDirs, 'folder'),
    excludedFiles > 0 && countOf(excludedFiles, 'file'),
  ]
    .filter(Boolean)
    .join(' and ')

  const sentence = `The last run skipped ${skipped || 'nothing'} because of ${patterns}.`
  // Without this a folder holding thousands of files reads like a single document.
  return excludedDirs > 0 ? `${sentence} A skipped folder counts once, whatever is inside it.` : sentence
}

/**
 * Read-only view of what the server indexes: folders, file types and exclude
 * patterns. A file that is missing from the search is usually outside of these.
 * With `lastScan` it also tells how much the exclude patterns kept out of the last run.
 * @param {{ settings: import('../hooks/useIndexStatus.js').IndexSettings, lastScan?: import('../hooks/useIndexStatus.js').LastScan | null }} props
 */
function IndexSettings({ settings, lastScan = null }) {
  return (
    <>
      <SettingsGroup
        label="Folders"
        variable="SEARCH_DIRS"
        items={settings.searchDirs}
        empty="No folders configured, so nothing is indexed."
      />
      <SettingsGroup
        label="File types"
        variable="EXTENSIONS"
        items={settings.extensions}
        empty="No file types configured, so nothing is indexed."
      />
      <SettingsGroup
        label="Excluded"
        variable="EXCLUDE"
        items={settings.exclude}
        empty="No exclude patterns configured."
      >
        {settings.exclude.length > 0 && lastScan && (
          <p className="settings-note">{skippedSentence(lastScan, settings.exclude.length)}</p>
        )}
        <p className="settings-note">Hidden folders (names starting with a dot) are always skipped.</p>
      </SettingsGroup>
    </>
  )
}

const TABS = [
  { id: 'index', label: 'Index', subtitle: 'What nanosearch indexes. Set on the server, read-only here.' },
  { id: 'mcp', label: 'MCP', subtitle: 'Let Claude and other AI assistants search your documents.' },
]

/**
 * The settings, one tab each: what gets indexed, and the MCP server.
 * The MCP tab loads its data only once it is opened.
 * @param {{ settings: import('../hooks/useIndexStatus.js').IndexSettings, lastScan?: import('../hooks/useIndexStatus.js').LastScan | null, onClose: () => void }} props
 */
export function SettingsDialog({ settings, lastScan = null, onClose }) {
  const [active, setActive] = useState('index')
  const tabRefs = useRef({})
  const id = useId()
  const tab = TABS.find((t) => t.id === active)

  // Arrow keys move between the tabs, as in every other tab list.
  function onTabKeyDown(e) {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key]
    if (!step) return
    e.preventDefault()
    const next = TABS[(TABS.indexOf(tab) + step + TABS.length) % TABS.length]
    setActive(next.id)
    tabRefs.current[next.id]?.focus()
  }

  return (
    <Dialog title="Settings" subtitle={tab.subtitle} onClose={onClose}>
      <div className="segmented settings-tabs" role="tablist" aria-label="Settings sections">
        {TABS.map((t) => (
          <button
            key={t.id}
            ref={(el) => (tabRefs.current[t.id] = el)}
            type="button"
            role="tab"
            id={`${id}-tab-${t.id}`}
            className="segmented-option"
            aria-selected={t.id === active}
            aria-controls={`${id}-panel`}
            tabIndex={t.id === active ? 0 : -1}
            onClick={() => setActive(t.id)}
            onKeyDown={onTabKeyDown}
          >
            {t.label}
          </button>
        ))}
      </div>
      <div className="settings-panel" role="tabpanel" id={`${id}-panel`} aria-labelledby={`${id}-tab-${active}`}>
        {active === 'index' ? <IndexSettings settings={settings} lastScan={lastScan} /> : <McpSettings />}
      </div>
    </Dialog>
  )
}
