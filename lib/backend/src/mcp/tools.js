/*
 * Copyright (c) 2026 by Christian Kellner.
 * Licensed under Apache-2.0 with Commons Clause and Attribution/Naming Clause
 */

/**
 * The tools of the MCP server. Every tool is one entry in TOOLS and on by
 * default; the user switches single tools off under Settings - MCP, and a tool
 * that is off is missing from the server built for the next request.
 */

import { McpServer, inputRequired, inputResponse } from '@modelcontextprotocol/server'
import { z } from 'zod'
import logger from '../logger.js'
import { buildMatch, getFileMeta, getFileText, searchDocuments } from '../db/queries.js'

/** Most results one search returns. */
const MAX_RESULTS = 50

/** Characters of document text one read_document call returns. */
const READ_CHUNK = 40_000

/** Short orientation for the agent, sent with the initialize response. */
const INSTRUCTIONS = `nanosearch is a full-text search over the user's own documents (PDF, Word, Markdown, HTML, RTF, plain text, and scans read with OCR).

How to help the user find a document:
1. search_documents. When there are many hits, narrow them down together with the user: more words, exclude, any_of, file_types, folder, modified_after / modified_before.
2. Show the results as a numbered list (file name, folder, date, a few words of the snippet) and ask the user which document they mean.
3. Call get_document_link for the document the user picked and give them the URL. It opens the document inside nanosearch.

read_document sends the text of a document to you. Before every read_document call, ask the user in the chat and name each document you want to read with its file name and full path. Call it only after the user said yes, one call per document, and only for the documents they agreed to. nanosearch asks the user to confirm every read as well.

Tools that are switched off in nanosearch's settings do not appear here; ask the user to switch one on if you need it.`

const READS = { readOnlyHint: true, openWorldHint: false }

const pathParam = z
  .string()
  .min(1)
  .max(4096)
  .describe('Full path of the document, exactly as search_documents returned it.')

const dateParam = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD.')
  .refine((s) => !Number.isNaN(Date.parse(s)), 'Not a valid date.')

/**
 * Turns a result into a tool result with the data as JSON text.
 * @param {object} data
 */
function json(data) {
  return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] }
}

/**
 * A failed call the agent can read and react to.
 * @param {string} message
 */
function refusal(message) {
  return { isError: true, content: [{ type: 'text', text: message }] }
}

/** @param {number} ms */
function isoDate(ms) {
  return new Date(ms).toISOString().slice(0, 10)
}

/**
 * @typedef {object} ToolContext
 * @property {import('better-sqlite3').Database} db
 * @property {string} baseUrl - Origin the client reached nanosearch at, e.g. https://search.example.com.
 */

/**
 * @typedef {object} ToolDefinition
 * @property {string} name
 * @property {string} title
 * @property {string} summary - One line for the Settings page.
 * @property {string} description - What the agent reads to decide when to call it.
 * @property {import('zod').ZodObject} inputSchema
 * @property {(args: object, ctx: ToolContext, mcp: object) => object | Promise<object>} run
 */

/** @type {ToolDefinition[]} */
export const TOOLS = [
  {
    name: 'search_documents',
    title: 'Search documents',
    summary: 'Full-text search with filters. Returns file names, paths and a snippet around the hits.',
    description:
      'Searches the full text of the indexed documents and returns the best matches first: file name, path, folder, type, last change and a snippet with the hits in **double asterisks**. ' +
      'Words match as prefixes ("rechn" finds "Rechnung") unless exact is set. Use the filters to narrow a long list down. ' +
      'Show the results to the user as a numbered list and ask which document they mean before calling get_document_link.',
    inputSchema: z.object({
      query: z
        .string()
        .max(1000)
        .optional()
        .describe('Words that all have to appear in the document, in any order. E.g. "steuer 2024 bescheid".'),
      any_of: z
        .array(z.string().max(200))
        .max(20)
        .optional()
        .describe('At least one of these has to appear as well. An entry with several words needs all of them.'),
      exclude: z
        .array(z.string().max(200))
        .max(20)
        .optional()
        .describe('None of these may appear. An entry with several words excludes documents that have all of them.'),
      exact: z.boolean().optional().describe('Whole words only, no prefix matching. Default false.'),
      file_types: z
        .array(z.string().regex(/^\.?[\w-]{1,16}$/, 'A file extension such as pdf or docx.'))
        .max(20)
        .optional()
        .describe('Only files with one of these extensions, e.g. ["pdf", "docx"].'),
      folder: z
        .string()
        .max(1000)
        .optional()
        .describe('Only files whose folder path contains this text, e.g. "Steuern" or "Steuern/2024".'),
      modified_after: dateParam.optional().describe('Only files last changed on or after this date, YYYY-MM-DD.'),
      modified_before: dateParam.optional().describe('Only files last changed before this date, YYYY-MM-DD.'),
      limit: z
        .number()
        .int()
        .min(1)
        .max(MAX_RESULTS)
        .optional()
        .describe(`Most results to return, 1 to ${MAX_RESULTS}. Default 20.`),
    }),
    run(args, { db }) {
      const match = buildMatch({
        all: args.query ?? '',
        any: args.any_of ?? [],
        none: args.exclude ?? [],
        exact: args.exact ?? false,
      })
      if (!match) return refusal('Nothing to search for. Pass words in query or any_of.')
      const limit = args.limit ?? 20
      let rows
      try {
        rows = searchDocuments(db, match, {
          extensions: args.file_types ?? [],
          folder: args.folder ?? '',
          modifiedAfter: args.modified_after ? Date.parse(args.modified_after) : undefined,
          modifiedBefore: args.modified_before ? Date.parse(args.modified_before) : undefined,
          limit,
        })
      } catch (err) {
        logger.warn({ err }, 'MCP search failed')
        return refusal('The search failed. Try other words.')
      }
      const results = rows.map(({ mtime, size, ...row }) => ({ ...row, modified: isoDate(mtime), size }))
      return json({
        count: results.length,
        results,
        ...(results.length === limit && {
          note: `Showing the best ${limit}. There may be more: narrow the search down or raise limit.`,
        }),
      })
    },
  },
  {
    name: 'get_document_link',
    title: 'Get document link',
    summary: 'Returns a nanosearch URL that opens one document in the viewer.',
    description:
      'Returns the URL of a page in nanosearch that shows one document, the same view as picking it from the results in nanosearch. ' +
      'Call it for the document the user chose and give them the URL.',
    inputSchema: z.object({
      path: pathParam,
      query: z
        .string()
        .max(1000)
        .optional()
        .describe('The search words. They are highlighted in the document and filled into the search box.'),
    }),
    run({ path, query }, { db, baseUrl }) {
      const file = getFileMeta(db, path)
      if (!file) return refusal(`Not in the index: ${path}. Use a path from search_documents.`)
      const params = new URLSearchParams({ file: file.path })
      if (query?.trim()) params.set('q', query.trim())
      return json({ filename: file.filename, path: file.path, url: `${baseUrl}/?${params}` })
    },
  },
  {
    name: 'read_document',
    title: 'Read document',
    summary: 'Sends the text of one document to the assistant. Asks you to confirm every read first.',
    description:
      'Returns the text nanosearch extracted from one document (OCR text for scans), to tell similar hits apart or to answer a question about the content. ' +
      'ALWAYS ask the user in the chat before calling this, naming each document by file name and full path, and call it only after they said yes. ' +
      'One call per document. nanosearch shows the user a confirmation for every call and refuses the read when they decline.',
    inputSchema: z.object({
      path: pathParam,
      offset: z
        .number()
        .int()
        .min(0)
        .optional()
        .describe(
          `Character to start at, for documents longer than ${READ_CHUNK.toLocaleString('en')} characters. Default 0.`,
        ),
    }),
    run({ path, offset = 0 }, { db }, mcp) {
      const file = getFileMeta(db, path)
      if (!file) return refusal(`Not in the index: ${path}. Use a path from search_documents.`)

      // The confirmation runs through the client's own UI, not through the
      // agent: the agent cannot answer it, so no text leaves without a yes.
      const answer = inputResponse(mcp.mcpReq.inputResponses, 'confirm')
      if (answer.kind !== 'elicit') {
        return inputRequired({
          inputRequests: {
            confirm: inputRequired.elicit({
              message:
                `Allow the assistant to read this document?\n\n${file.filename}\n${file.path}\n\n` +
                'Its text is sent to the assistant.',
              requestedSchema: z.object({}),
            }),
          },
        })
      }
      if (answer.action !== 'accept') {
        logger.info(`MCP read_document declined by the user: ${file.path}`)
        return refusal(`The user declined reading ${file.filename}. Do not ask for it again unless they bring it up.`)
      }

      const text = getFileText(db, path) ?? ''
      const end = Math.min(offset + READ_CHUNK, text.length)
      logger.info(`MCP read_document: ${file.path}`)
      return json({
        filename: file.filename,
        path: file.path,
        modified: isoDate(file.mtime),
        totalChars: text.length,
        offset,
        text: text.slice(offset, end),
        ...(end < text.length && { nextOffset: end }),
      })
    },
  },
]

/**
 * Builds an MCP server with the tools that are switched on.
 * @param {ToolContext & { disabled: Set<string>, version: string }} options
 * @returns {McpServer}
 */
export function createMcpServer({ db, baseUrl, disabled, version }) {
  const server = new McpServer({ name: 'nanosearch', version }, { instructions: INSTRUCTIONS })
  for (const tool of TOOLS) {
    if (disabled.has(tool.name)) continue
    server.registerTool(
      tool.name,
      { title: tool.title, description: tool.description, inputSchema: tool.inputSchema, annotations: READS },
      (args, mcp) => tool.run(args, { db, baseUrl }, mcp),
    )
  }
  return server
}
