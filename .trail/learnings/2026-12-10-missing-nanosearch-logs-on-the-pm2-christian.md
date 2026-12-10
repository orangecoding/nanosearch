---
title: 'Missing nanosearch logs on the PM2 host came from LOG_LEVEL, not from how pino writes'
author: Christian
date: 2026-12-10
branch: master
cost: { minutes: 6, tokens: 47640 }
id: l-ea83d455
scope: repo
status: active
src: agent
touches:
  - package.json
  - lib/backend/src/logger.js
  - lib/backend/src/config.js
---

## Decided

When nanosearch logs nothing in Hawkeye, check LOG_LEVEL in the deployment's env file first (/Users/homelab/dev/data/nanosearch/.env on the PM2 host). It was set above info there, so every pino and Fastify line was filtered out. Only console.log lines (the old startup line, the dotenv banner) showed up, because they ignore LOG_LEVEL. Moving the startup line to logger.info made the app look completely silent.

The logger prints one readable line per entry in every environment, `[yyyy-mm-dd HH:MM:ss] INFO: message` plus extra fields as JSON, like NanoWiki and Fredy. Raw pino JSON in production was hard to read in Hawkeye.

## Tried and ruled out

- pino's default destination (sonic-boom on fd 1) bypassing PM2: writing through process.stdout changed nothing, lines only appeared once LOG_LEVEL was info. Locally PM2 7.1 captures fd 1 writes in fork and cluster mode anyway.
- PM2 cluster mode before 7.1: the host runs fork mode.
- Hawkeye dropping JSON lines: it stores them and reads "level":"info".

## Watch out

Hawkeye only shows env var names, not values, so LOG_LEVEL cannot be checked from Claude, ask the user to grep the env file. Silence across all info-level lines (Fastify request logs included) while console.log output arrives points to the level, not to the transport.

In the code: lib/backend/src/logger.js, lib/backend/src/config.js (logLevel)
