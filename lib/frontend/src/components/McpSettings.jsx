/*
 * Copyright (c) 2026 by Christian Kellner.
 * Licensed under Apache-2.0 with Commons Clause and Attribution/Naming Clause
 */

import { useCallback, useEffect, useId, useState } from 'react'
import { AlertIcon, CheckIcon, CopyIcon, RefreshIcon } from './Icons.jsx'
import { useCopy } from '../hooks/useCopy.js'

/**
 * @typedef {{ name: string, title: string, summary: string, enabled: boolean }} McpTool
 * @typedef {{ token: string, tools: McpTool[] }} McpStatus
 */

const COPY_LABELS = { idle: 'Copy', done: 'Copied', failed: 'Copy failed' }

/**
 * The token with all but its prefix and last four characters hidden.
 * @param {string} token
 * @returns {string}
 */
function maskToken(token) {
  return `${token.slice(0, 7)}${'•'.repeat(16)}${token.slice(-4)}`
}

/**
 * Sends a request to the MCP settings API and returns the new status.
 * @param {string} url
 * @param {RequestInit} [init]
 * @returns {Promise<McpStatus>}
 */
async function request(url, init) {
  const res = await fetch(url, init)
  if (!res.ok) throw new Error(`${init?.method ?? 'GET'} ${url} answered ${res.status}`)
  return res.json()
}

/**
 * A button that copies `text` and says for a moment whether it worked.
 * @param {{ text: string, label: string }} props - `label` names what is copied, for screen readers.
 */
function CopyButton({ text, label }) {
  const { state, copy } = useCopy()
  return (
    <button
      type="button"
      className={`btn btn--secondary btn--sm${state === 'done' ? ' mcp-copy--done' : ''}`}
      aria-label={state === 'idle' ? `Copy ${label}` : `${COPY_LABELS[state]}: ${label}`}
      onClick={() => copy(text)}
    >
      {state === 'done' ? <CheckIcon size={14} strokeWidth={2.6} /> : <CopyIcon size={14} />}
      {COPY_LABELS[state]}
    </button>
  )
}

/**
 * Settings - MCP: the command that adds nanosearch to Claude Code, the access
 * token with its rotation, and one switch per tool.
 */
export function McpSettings() {
  /** @type {[McpStatus | null, (s: McpStatus | null) => void]} */
  const [status, setStatus] = useState(null)
  const [loadFailed, setLoadFailed] = useState(false)
  const [saveFailed, setSaveFailed] = useState(false)
  const [showToken, setShowToken] = useState(false)
  const [confirmRotate, setConfirmRotate] = useState(false)
  const [pending, setPending] = useState(null)
  const id = useId()

  const load = useCallback(async () => {
    setLoadFailed(false)
    try {
      setStatus(await request('/api/mcp'))
    } catch {
      setLoadFailed(true)
    }
  }, [])

  useEffect(() => {
    load()
  }, [load])

  /** Runs one change and shows its result, or says that it failed. */
  async function save(what, url, init) {
    setPending(what)
    setSaveFailed(false)
    try {
      setStatus(await request(url, { ...init, headers: { 'Content-Type': 'application/json' } }))
    } catch {
      setSaveFailed(true)
    } finally {
      setPending(null)
    }
  }

  async function rotate() {
    await save('token', '/api/mcp/token', { method: 'POST', body: '{}' })
    setConfirmRotate(false)
  }

  if (loadFailed) {
    return (
      <div className="callout callout--danger" role="alert">
        <AlertIcon size={18} />
        <span>
          The MCP settings could not be loaded.{' '}
          <button type="button" className="link-button" onClick={load}>
            Try again
          </button>
        </span>
      </div>
    )
  }
  if (!status) return <p className="settings-note">Loading…</p>

  const endpoint = `${window.location.origin}/mcp`
  const commandFor = (token) =>
    `claude mcp add --transport http --scope user nanosearch ${endpoint} --header "Authorization: Bearer ${token}"`
  const shownToken = showToken ? status.token : maskToken(status.token)

  return (
    <>
      {saveFailed && (
        <div className="callout callout--danger" role="alert">
          <AlertIcon size={18} />
          <span>The change could not be saved. Try again.</span>
        </div>
      )}

      <section className="settings-group" aria-labelledby={`${id}-connect`}>
        <div className="settings-group-head">
          <h3 id={`${id}-connect`} className="eyebrow">
            Add to Claude Code
          </h3>
          <CopyButton text={commandFor(status.token)} label="command" />
        </div>
        <pre className="mcp-command">
          <code>{commandFor(shownToken)}</code>
        </pre>
        <p className="settings-note">
          Run it in a terminal, then check with <code>claude mcp list</code>. Other MCP clients connect to{' '}
          <code>{endpoint}</code> with the token as <code>Authorization: Bearer</code> header.
        </p>
      </section>

      <section className="settings-group" aria-labelledby={`${id}-token`}>
        <div className="settings-group-head">
          <h3 id={`${id}-token`} className="eyebrow">
            Token
          </h3>
          <div className="mcp-actions">
            <button type="button" className="btn btn--ghost btn--sm" onClick={() => setShowToken((v) => !v)}>
              {showToken ? 'Hide' : 'Show'}
            </button>
            <CopyButton text={status.token} label="token" />
            <button
              type="button"
              className="btn btn--secondary btn--sm"
              onClick={() => setConfirmRotate(true)}
              disabled={confirmRotate}
            >
              <RefreshIcon size={14} />
              Rotate
            </button>
          </div>
        </div>
        <code className="mcp-token">{shownToken}</code>
        {confirmRotate && (
          <div className="callout callout--danger mcp-rotate" role="alert">
            <AlertIcon size={18} />
            <div className="mcp-rotate-body">
              <span>
                The current token stops working at once. Every client that uses it loses access until you add nanosearch
                again with the new command.
              </span>
              <div className="mcp-actions">
                <button type="button" className="btn btn--secondary btn--sm" onClick={() => setConfirmRotate(false)}>
                  Cancel
                </button>
                <button
                  type="button"
                  className="btn btn--danger btn--sm"
                  onClick={rotate}
                  disabled={pending === 'token'}
                  autoFocus
                >
                  Rotate token
                </button>
              </div>
            </div>
          </div>
        )}
      </section>

      <section className="settings-group" aria-labelledby={`${id}-tools`}>
        <div className="settings-group-head">
          <h3 id={`${id}-tools`} className="eyebrow">
            Tools
          </h3>
        </div>
        <ul className="mcp-tools" role="list" aria-labelledby={`${id}-tools`}>
          {status.tools.map((tool) => (
            <li key={tool.name} className="mcp-tool">
              <span className="mcp-tool-text">
                <span className="mcp-tool-name" id={`${id}-${tool.name}`}>
                  {tool.title} <code>{tool.name}</code>
                </span>
                <span className="mcp-tool-summary">{tool.summary}</span>
              </span>
              <input
                type="checkbox"
                role="switch"
                className="switch-input"
                aria-labelledby={`${id}-${tool.name}`}
                checked={tool.enabled}
                disabled={pending === tool.name}
                onChange={(e) =>
                  save(tool.name, `/api/mcp/tools/${encodeURIComponent(tool.name)}`, {
                    method: 'PUT',
                    body: JSON.stringify({ enabled: e.target.checked }),
                  })
                }
              />
            </li>
          ))}
        </ul>
        <p className="settings-note">A tool that is off is gone for the assistant from its next request on.</p>
      </section>
    </>
  )
}
