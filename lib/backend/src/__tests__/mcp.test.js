/*
 * Copyright (c) 2026 by Christian Kellner.
 * Licensed under Apache-2.0 with Commons Clause and Attribution/Naming Clause
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import Fastify from 'fastify'
import { createDb } from '../db/schema.js'
import { buildMatch, upsertFile } from '../db/queries.js'
import { getMcpToken } from '../mcp/settings.js'
import mcpRoute from '../routes/mcp.js'

/** The per-request envelope a 2026-07-28 client such as Claude Code sends. */
const ENVELOPE = {
  'io.modelcontextprotocol/protocolVersion': '2026-07-28',
  'io.modelcontextprotocol/clientInfo': { name: 'test', version: '1' },
  'io.modelcontextprotocol/clientCapabilities': { elicitation: { form: {} } },
}

let db
let app

beforeEach(async () => {
  db = createDb(':memory:')
  upsertFile(db, {
    path: '/docs/Steuern/2024/bescheid.pdf',
    mtime: Date.parse('2024-05-01'),
    size: 10,
    type: 'pdf',
    content: 'Einkommensteuerbescheid 2024 Finanzamt Köln',
  })
  upsertFile(db, {
    path: '/docs/Rechnungen/rechnung.txt',
    mtime: Date.parse('2023-01-01'),
    size: 10,
    type: 'txt',
    content: 'Rechnung an das Finanzamt, bezahlt',
  })
  app = Fastify({ logger: false })
  await app.register(mcpRoute, { db })
  await app.ready()
})

afterEach(() => app.close())

/**
 * Sends one JSON-RPC request to /mcp the way a 2026-07-28 client does.
 * @returns {Promise<{ statusCode: number, body: any }>}
 */
async function rpc(method, params = {}, { token = getMcpToken(db), headers = {} } = {}) {
  const res = await app.inject({
    method: 'POST',
    url: '/mcp',
    headers: {
      authorization: `Bearer ${token}`,
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
      'mcp-protocol-version': '2026-07-28',
      'mcp-method': method,
      ...(params.name && { 'mcp-name': params.name }),
      ...headers,
    },
    payload: { jsonrpc: '2.0', id: 1, method, params: { ...params, _meta: ENVELOPE } },
  })
  return { statusCode: res.statusCode, body: res.statusCode === 200 ? JSON.parse(res.body) : res.body }
}

/** Calls a tool and returns its result, with the JSON text parsed when it is not an error. */
async function callTool(name, args, extra = {}) {
  const { body } = await rpc('tools/call', { name, arguments: args, ...extra })
  const result = body.result
  if (result.resultType === 'input_required' || result.isError) return result
  return JSON.parse(result.content[0].text)
}

describe('buildMatch', () => {
  it('requires every word, as prefixes', () => {
    expect(buildMatch({ all: 'steuer 2024' })).toBe('"steuer"* AND "2024"*')
  })

  it('adds alternatives and exclusions', () => {
    expect(buildMatch({ all: 'rechnung', any: ['strom', 'gas wasser'], none: ['mahnung'], exact: true })).toBe(
      '("rechnung" AND ("strom" OR ("gas" AND "wasser"))) NOT "mahnung"',
    )
  })

  it('is empty without anything positive to search for', () => {
    expect(buildMatch({ all: ' ... ', none: ['x'] })).toBe('')
  })
})

describe('/mcp authentication', () => {
  it('refuses requests without the current token', async () => {
    const res = await app.inject({ method: 'POST', url: '/mcp', payload: {} })
    expect(res.statusCode).toBe(401)
    expect((await rpc('tools/list', {}, { token: 'ns_mcp_wrong' })).statusCode).toBe(401)
  })

  it('stops accepting the old token once it is rotated', async () => {
    const old = getMcpToken(db)
    const res = await app.inject({ method: 'POST', url: '/api/mcp/token', payload: {} })
    expect(res.statusCode).toBe(200)
    expect(JSON.parse(res.body).token).not.toBe(old)
    expect((await rpc('tools/list', {}, { token: old })).statusCode).toBe(401)
    expect((await rpc('tools/list')).statusCode).toBe(200)
  })
})

describe('MCP tools', () => {
  it('lists every tool while none is switched off', async () => {
    const { body } = await rpc('tools/list')
    expect(body.result.tools.map((t) => t.name)).toEqual(['search_documents', 'get_document_link', 'read_document'])
  })

  it('leaves a switched-off tool out and refuses to call it', async () => {
    await app.inject({ method: 'PUT', url: '/api/mcp/tools/read_document', payload: { enabled: false } })
    const { body } = await rpc('tools/list')
    expect(body.result.tools.map((t) => t.name)).not.toContain('read_document')
    const call = await rpc('tools/call', { name: 'read_document', arguments: { path: '/docs/a.pdf' } })
    expect(call.body.error ?? call.body.result.isError).toBeTruthy()
  })

  it('searches with filters and marks the hits in plain text', async () => {
    const data = await callTool('search_documents', { query: 'finanzamt', file_types: ['pdf'], folder: 'Steuern' })
    expect(data.count).toBe(1)
    expect(data.results[0]).toMatchObject({
      path: '/docs/Steuern/2024/bescheid.pdf',
      filename: 'bescheid.pdf',
      folder: '/docs/Steuern/2024',
      modified: '2024-05-01',
    })
    expect(data.results[0].snippet).toContain('**Finanzamt**')
  })

  it('narrows by exclusion and by date', async () => {
    expect((await callTool('search_documents', { query: 'finanzamt', exclude: ['bezahlt'] })).count).toBe(1)
    const before = await callTool('search_documents', { query: 'finanzamt', modified_before: '2024-01-01' })
    expect(before.results.map((r) => r.filename)).toEqual(['rechnung.txt'])
  })

  it('treats the folder filter as part of the folder, not of the file name', async () => {
    expect((await callTool('search_documents', { query: 'finanzamt', folder: 'rechnung.txt' })).count).toBe(0)
  })

  it('refuses a search without words', async () => {
    expect((await callTool('search_documents', { exclude: ['x'] })).isError).toBe(true)
  })

  it('links to the viewer at the origin the client used', async () => {
    const { body } = await rpc(
      'tools/call',
      { name: 'get_document_link', arguments: { path: '/docs/Steuern/2024/bescheid.pdf', query: 'finanzamt' } },
      { headers: { 'x-forwarded-proto': 'https', 'x-forwarded-host': 'search.example.com' } },
    )
    const data = JSON.parse(body.result.content[0].text)
    expect(data.url).toBe('https://search.example.com/?file=%2Fdocs%2FSteuern%2F2024%2Fbescheid.pdf&q=finanzamt')
  })

  it('gives no link for a file outside the index', async () => {
    expect((await callTool('get_document_link', { path: '/etc/passwd' })).isError).toBe(true)
  })
})

describe('read_document', () => {
  const path = '/docs/Steuern/2024/bescheid.pdf'

  it('asks the user first and names the document', async () => {
    const result = await callTool('read_document', { path })
    expect(result.resultType).toBe('input_required')
    const { method, params } = result.inputRequests.confirm
    expect(method).toBe('elicitation/create')
    expect(params.message).toContain('bescheid.pdf')
    expect(params.message).toContain(path)
    expect(JSON.stringify(result)).not.toContain('Finanzamt Köln')
  })

  it('returns the text once the user accepted', async () => {
    const data = await callTool(
      'read_document',
      { path },
      { inputResponses: { confirm: { action: 'accept', content: {} } } },
    )
    expect(data).toMatchObject({ filename: 'bescheid.pdf', text: 'Einkommensteuerbescheid 2024 Finanzamt Köln' })
  })

  it.each(['decline', 'cancel'])('returns nothing when the user chose %s', async (action) => {
    const result = await callTool('read_document', { path }, { inputResponses: { confirm: { action } } })
    expect(result.isError).toBe(true)
    expect(JSON.stringify(result)).not.toContain('Finanzamt Köln')
  })

  it('refuses clients that cannot ask the user', async () => {
    // A 2025-era client served statelessly cannot receive the confirmation request.
    const res = await app.inject({
      method: 'POST',
      url: '/mcp',
      headers: {
        authorization: `Bearer ${getMcpToken(db)}`,
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream',
        'mcp-protocol-version': '2025-06-18',
      },
      payload: { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'read_document', arguments: { path } } },
    })
    expect(res.body).toContain('"isError":true')
    expect(res.body).not.toContain('Finanzamt Köln')
  })
})

describe('Settings API', () => {
  it('shows the token and every tool, switched on by default', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/mcp' })
    const data = JSON.parse(res.body)
    expect(data.token).toMatch(/^ns_mcp_[\w-]{43}$/)
    expect(data.tools.every((t) => t.enabled)).toBe(true)
  })

  it('switches a tool off and on again', async () => {
    const off = await app.inject({ method: 'PUT', url: '/api/mcp/tools/search_documents', payload: { enabled: false } })
    expect(JSON.parse(off.body).tools.find((t) => t.name === 'search_documents').enabled).toBe(false)
    const on = await app.inject({ method: 'PUT', url: '/api/mcp/tools/search_documents', payload: { enabled: true } })
    expect(JSON.parse(on.body).tools.find((t) => t.name === 'search_documents').enabled).toBe(true)
  })

  it('rejects unknown tools and values that are not booleans', async () => {
    expect(
      (await app.inject({ method: 'PUT', url: '/api/mcp/tools/nope', payload: { enabled: true } })).statusCode,
    ).toBe(404)
    expect(
      (await app.inject({ method: 'PUT', url: '/api/mcp/tools/read_document', payload: { enabled: 'no' } })).statusCode,
    ).toBe(400)
  })

  it('does not rotate the token on a request a cross-site form could send', async () => {
    const before = getMcpToken(db)
    const res = await app.inject({
      method: 'POST',
      url: '/api/mcp/token',
      headers: { 'content-type': 'text/plain' },
      payload: 'x',
    })
    expect(res.statusCode).toBe(415)
    expect(getMcpToken(db)).toBe(before)
  })
})
