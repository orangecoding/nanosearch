/*
 * Copyright (c) 2026 by Christian Kellner.
 * Licensed under Apache-2.0 with Commons Clause and Attribution/Naming Clause
 */

import { readFileSync } from 'node:fs'
import { createMcpHandler } from '@modelcontextprotocol/server'
import logger from '../logger.js'
import { TOOLS, createMcpServer } from '../mcp/tools.js'
import { getDisabledTools, getMcpToken, isMcpToken, rotateMcpToken, setToolEnabled } from '../mcp/settings.js'

const { version } = JSON.parse(readFileSync(new URL('../../../../package.json', import.meta.url), 'utf8'))

/**
 * The first value of a header that a proxy may have sent more than once.
 * @param {string | string[] | undefined} value
 * @returns {string | undefined}
 */
function firstHeader(value) {
  const first = (Array.isArray(value) ? value[0] : value)?.split(',')[0].trim()
  return first || undefined
}

/**
 * The origin the client reached nanosearch at, for the links the tools hand
 * out. A reverse proxy or the Vite dev server says so in X-Forwarded-*. The
 * caller holds the token and only gets its own links back, so a forged header
 * changes nothing but the caller's own links.
 * @param {import('fastify').FastifyRequest} request
 * @returns {string}
 */
function publicOrigin(request) {
  const proto = firstHeader(request.headers['x-forwarded-proto']) ?? request.protocol
  const host = firstHeader(request.headers['x-forwarded-host']) ?? request.host
  return `${proto}://${host}`
}

/**
 * The SDK handler speaks web-standard Request/Response. Fastify has already
 * parsed the JSON body, so it goes in as `parsedBody` and the Request carries
 * only method, URL and headers. The URL carries the public origin, which the
 * server factory reads back for the links.
 * @param {import('fastify').FastifyRequest} request
 * @returns {Request}
 */
function toWebRequest(request) {
  const headers = new Headers()
  for (const [name, value] of Object.entries(request.headers)) {
    if (value === undefined || name === 'content-length') continue
    headers.set(name, Array.isArray(value) ? value.join(', ') : String(value))
  }
  return new Request(`${publicOrigin(request)}${request.url}`, { method: request.method, headers })
}

/**
 * The bearer token of a request, or null without a well-formed Authorization header.
 * @param {import('fastify').FastifyRequest} request
 * @returns {string | null}
 */
function bearerToken(request) {
  const match = /^Bearer\s+(\S+)\s*$/i.exec(request.headers.authorization ?? '')
  return match ? match[1] : null
}

/**
 * Registers the MCP server at /mcp (Streamable HTTP, stateless, bearer token)
 * and the routes behind Settings - MCP:
 *   GET  /api/mcp                current token and tools
 *   POST /api/mcp/token          rotate the token
 *   PUT  /api/mcp/tools/:name    switch one tool on or off, body { enabled }
 * @param {import('fastify').FastifyInstance} fastify
 * @param {{ db: import('better-sqlite3').Database }} options
 */
export default async function mcpRoute(fastify, { db }) {
  const status = () => {
    const disabled = getDisabledTools(db)
    return {
      token: getMcpToken(db),
      tools: TOOLS.map(({ name, title, summary }) => ({ name, title, summary, enabled: !disabled.has(name) })),
    }
  }

  fastify.get('/api/mcp', async () => status())

  // A JSON body is required on the changing routes: a cross-site form can
  // only send text/plain or form bodies, so it cannot rotate the token.
  fastify.post('/api/mcp/token', async (request, reply) => {
    if (typeof request.body !== 'object' || request.body === null) {
      return reply.code(415).send({ error: 'Send a JSON body' })
    }
    rotateMcpToken(db)
    logger.info('MCP token rotated')
    return status()
  })

  fastify.put('/api/mcp/tools/:name', async (request, reply) => {
    const { name } = request.params
    const enabled = request.body?.enabled
    if (!TOOLS.some((tool) => tool.name === name)) return reply.code(404).send({ error: 'Unknown tool' })
    if (typeof enabled !== 'boolean') return reply.code(400).send({ error: 'enabled must be true or false' })
    setToolEnabled(db, name, enabled)
    logger.info(`MCP tool ${name} switched ${enabled ? 'on' : 'off'}`)
    return status()
  })

  // Stateless: a fresh server per request, so a switched-off tool is gone from
  // the next request on, and nothing is kept between calls.
  const handler = createMcpHandler(
    ({ requestInfo }) =>
      createMcpServer({
        db,
        baseUrl: new URL(requestInfo.url).origin,
        disabled: getDisabledTools(db),
        version,
      }),
    { onerror: (err) => logger.warn({ err }, 'MCP request failed') },
  )
  fastify.addHook('onClose', () => handler.close())

  fastify.route({
    method: ['GET', 'POST', 'DELETE'],
    url: '/mcp',
    onRequest: async (request, reply) => {
      const token = bearerToken(request)
      if (token === null || !isMcpToken(db, token)) {
        logger.warn(`MCP request refused: ${token === null ? 'no token' : 'wrong token'}`)
        return reply
          .code(401)
          .header('WWW-Authenticate', 'Bearer realm="nanosearch"')
          .send({ error: 'Missing or wrong MCP token. Copy the current one from Settings - MCP in nanosearch.' })
      }
    },
    handler: async (request, reply) => {
      const response = await handler.fetch(toWebRequest(request), { parsedBody: request.body })
      return reply.send(response)
    },
  })
}
