/*
 * Copyright (c) 2026 by Christian Kellner.
 * Licensed under Apache-2.0 with Commons Clause and Attribution/Naming Clause
 */

/**
 * Turns one glob into a case-insensitive RegExp.
 * `*` matches anything except `/`, `**` matches anything including `/`,
 * `**` followed by `/` also matches zero directories, `?` matches one character
 * except `/`. Everything else is taken literally.
 * @param {string} glob
 * @returns {RegExp}
 */
function globToRegExp(glob) {
  let re = ''
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i]
    if (c === '*' && glob[i + 1] === '*') {
      if (glob[i + 2] === '/') {
        re += '(?:.*/)?'
        i += 2
      } else {
        re += '.*'
        i += 1
      }
    } else if (c === '*') {
      re += '[^/]*'
    } else if (c === '?') {
      re += '[^/]'
    } else {
      re += c.replace(/[.+^${}()|[\]\\]/g, '\\$&')
    }
  }
  return new RegExp(`^${re}$`, 'i')
}

/**
 * Compiles the EXCLUDE patterns into a predicate.
 *
 * A pattern without `/` is matched against the bare name of every file and
 * directory, at any depth (`_*`, `node_modules`, `*.tmp`). A pattern with `/` is
 * matched against the path relative to the configured search directory
 * (`Archive/old`, `**\/drafts`). A directory that matches is skipped together
 * with everything below it.
 * @param {string[]} patterns
 * @returns {(name: string, relPath: string) => boolean}
 */
export function compileExclude(patterns) {
  const byName = []
  const byPath = []
  for (const raw of patterns) {
    const pattern = raw.trim().replace(/\\/g, '/').replace(/\/+$/, '')
    // Decide the anchoring first: a leading `/` or `./` makes the pattern a path
    // pattern, and only then is it stripped, so `/private` matches the top level only.
    const anchored = pattern.includes('/')
    const glob = pattern.replace(/^\.?\//, '')
    if (!glob) continue
    ;(anchored ? byPath : byName).push(globToRegExp(glob))
  }
  if (byName.length === 0 && byPath.length === 0) return () => false
  return (name, relPath) => byName.some((re) => re.test(name)) || byPath.some((re) => re.test(relPath))
}
