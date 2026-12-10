/*
 * Copyright (c) 2026 by Christian Kellner.
 * Licensed under Apache-2.0 with Commons Clause and Attribution/Naming Clause
 */

import pino from 'pino'
import pretty from 'pino-pretty'
import { config } from './config.js'

const options = {
  level: config.logLevel || 'info',
  formatters: {
    level(label) {
      return { level: label }
    },
  },
}

/**
 * Shared pino logger instance, also used by Fastify.
 *
 * Production writes JSON lines. In development the output is pretty-printed
 * in this process and written through process.stdout: PM2 in cluster mode
 * hooks process.stdout.write and, depending on its version, forwards only what
 * passes that hook to its bus (and so to Hawkeye). A pino-pretty transport
 * writes to fd 1 from a worker thread, past the hook, and never shows up.
 * Colors only on a TTY, under PM2 the ANSI codes would hide the level.
 */
const logger =
  process.env.NODE_ENV === 'production' ? pino(options) : pino(options, pretty({ destination: process.stdout }))

export default logger
