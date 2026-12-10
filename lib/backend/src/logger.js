/*
 * Copyright (c) 2026 by Christian Kellner.
 * Licensed under Apache-2.0 with Commons Clause and Attribution/Naming Clause
 */

import pino from 'pino'
import pretty from 'pino-pretty'
import { config } from './config.js'

/**
 * Shared pino logger instance, also used by Fastify.
 *
 * Every environment prints one readable line per entry, the format of the
 * other apps on the PM2 host: `[2026-12-10 19:21:20] INFO: message`, extra
 * fields appended as JSON. Log viewers such as pm2-hawkeye read the level
 * from the `INFO:` label. Pretty-printed in this process and written through
 * process.stdout, the path console.log takes. Colors only on a TTY, under PM2
 * the ANSI codes would hide the level.
 */
const logger = pino(
  { level: config.logLevel || 'info' },
  pretty({
    destination: process.stdout,
    translateTime: 'SYS:yyyy-mm-dd HH:MM:ss',
    ignore: 'pid,hostname',
    singleLine: true,
  }),
)

export default logger
