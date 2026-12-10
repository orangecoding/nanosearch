---
title: Logs must go through process.stdout.write or they never reach PM2 and Hawkeye on the homelab host
author: Christian
date: 2026-12-10
branch: master
cost: { minutes: 10, tokens: 278867 }
id: l-f4451503
scope: repo
status: active
src: agent
touches:
  - lib/backend/src/logger.js
---

## Decided

The pino logger writes through process.stdout in production too (pino(options, process.stdout)), dev uses pino-pretty in-process with destination process.stdout. On the homelab PM2 host (fork mode, --time, NODE_ENV=production) only output that passes process.stdout.write reaches the app's PM2 log files and the bus: console.log lines and the dotenv banner arrived, NanoWiki (custom logger + Fastify stream on process.stdout.write) arrives, but not one pino/Fastify line written by sonic-boom to fd 1 ever showed up there, over days and many deploys.

## Tried and ruled out

- PM2 cluster mode before 7.1 as cause: the host runs fork mode.
- Hawkeye dropping JSON lines: its backfill read the PM2 log files and found nothing either, and it detects "level":"info" in JSON fine.
- Relying on pino's tamper check (it uses process.stdout when process.stdout.write is patched): it did not help on that host.
- Local reproduction with PM2 7.1 (fork, cluster, --time): everything arrives locally, so the host difference stays unexplained (PM2 version there unknown).

## Watch out

A test that patches process.stdout.write BEFORE the logger is created proves nothing: pino then picks process.stdout itself. Patch it after creation to see where pino really writes.

In the code: lib/backend/src/logger.js
