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
 * Production writes JSON lines, development pretty-prints in this process.
 * Both go through process.stdout.write, never straight to fd 1: on the PM2
 * host only what passes process.stdout.write reaches the app's log files and
 * the PM2 bus (and so Hawkeye). pino's default destination (sonic-boom on
 * fd 1) and a pino-pretty transport (worker thread) never showed up there.
 * Colors only on a TTY, under PM2 the ANSI codes would hide the level.
 */
const logger = pino(
  options,
  process.env.NODE_ENV === 'production' ? process.stdout : pretty({ destination: process.stdout }),
)

export default logger
