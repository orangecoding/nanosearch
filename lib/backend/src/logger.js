/*
 * Copyright (c) 2026 by Christian Kellner.
 * Licensed under Apache-2.0 with Commons Clause and Attribution/Naming Clause
 */

import pino from 'pino'
import { config } from './config.js'

/**
 * Shared pino logger instance, also used by Fastify.
 * Uses pino-pretty transport in development for human-readable output. Colors
 * only on a TTY: under PM2 the ANSI codes would hide the level label.
 */
const logger = pino({
  level: config.logLevel || 'info',
  formatters: {
    level(label) {
      return { level: label }
    },
  },
  ...(process.env.NODE_ENV !== 'production' && {
    transport: {
      target: 'pino-pretty',
    },
  }),
})

export default logger
