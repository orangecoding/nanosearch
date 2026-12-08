/*
 * Copyright (c) 2026 by Christian Kellner.
 * Licensed under Apache-2.0 with Commons Clause and Attribution/Naming Clause
 */

import { describe, it, expect } from 'vitest'
import { compileExclude } from '../indexer/exclude.js'

describe('compileExclude', () => {
  it('excludes nothing without patterns', () => {
    const isExcluded = compileExclude([])
    expect(isExcluded('anything', 'a/anything')).toBe(false)
  })

  it('ignores blank patterns', () => {
    const isExcluded = compileExclude(['', '  ', '/'])
    expect(isExcluded('anything', 'anything')).toBe(false)
  })

  it('matches a bare name at any depth', () => {
    const isExcluded = compileExclude(['node_modules'])
    expect(isExcluded('node_modules', 'node_modules')).toBe(true)
    expect(isExcluded('node_modules', 'a/b/node_modules')).toBe(true)
    expect(isExcluded('my_node_modules', 'my_node_modules')).toBe(false)
  })

  it('supports * and ? wildcards in names', () => {
    const isExcluded = compileExclude(['_*', '~$*', 'old-??'])
    expect(isExcluded('_backup', '_backup')).toBe(true)
    expect(isExcluded('_', '_')).toBe(true)
    expect(isExcluded('a_backup', 'a_backup')).toBe(false)
    expect(isExcluded('~$report.docx', '~$report.docx')).toBe(true)
    expect(isExcluded('old-12', 'old-12')).toBe(true)
    expect(isExcluded('old-123', 'old-123')).toBe(false)
  })

  it('treats regular expression characters literally', () => {
    const isExcluded = compileExclude(['$RECYCLE.BIN', 'a+b'])
    expect(isExcluded('$RECYCLE.BIN', '$RECYCLE.BIN')).toBe(true)
    expect(isExcluded('xRECYCLE.BIN', 'xRECYCLE.BIN')).toBe(false)
    expect(isExcluded('$RECYCLEXBIN', '$RECYCLEXBIN')).toBe(false)
    expect(isExcluded('a+b', 'a+b')).toBe(true)
    expect(isExcluded('aab', 'aab')).toBe(false)
  })

  it('matches case-insensitively', () => {
    const isExcluded = compileExclude(['$recycle.bin'])
    expect(isExcluded('$RECYCLE.BIN', '$RECYCLE.BIN')).toBe(true)
  })

  it('matches a pattern with a slash against the path relative to the search directory', () => {
    const isExcluded = compileExclude(['Archive/old'])
    expect(isExcluded('old', 'Archive/old')).toBe(true)
    expect(isExcluded('old', 'Other/Archive/old')).toBe(false)
    expect(isExcluded('old', 'old')).toBe(false)
  })

  it('lets * stop at a slash and ** cross it', () => {
    const isExcluded = compileExclude(['a/*/c', 'x/**/z'])
    expect(isExcluded('c', 'a/b/c')).toBe(true)
    expect(isExcluded('c', 'a/b/b/c')).toBe(false)
    expect(isExcluded('z', 'x/z')).toBe(true)
    expect(isExcluded('z', 'x/1/2/z')).toBe(true)
  })

  it('lets a leading **/ match at any depth including the top', () => {
    const isExcluded = compileExclude(['**/drafts/tmp'])
    expect(isExcluded('tmp', 'drafts/tmp')).toBe(true)
    expect(isExcluded('tmp', 'a/b/drafts/tmp')).toBe(true)
    expect(isExcluded('tmp', 'a/mydrafts/tmp')).toBe(false)
  })

  it('accepts a leading ./ or / and a trailing / on a pattern', () => {
    const isExcluded = compileExclude(['./Archive/old/', '/private/'])
    expect(isExcluded('old', 'Archive/old')).toBe(true)
    expect(isExcluded('old', 'x/Archive/old')).toBe(false)
    expect(isExcluded('private', 'private')).toBe(true)
    expect(isExcluded('private', 'a/private')).toBe(false)
  })

  it('anchors a single name with a leading / or ./ to the top of the search directory', () => {
    const anchored = compileExclude(['/private', './drafts'])
    expect(anchored('private', 'private')).toBe(true)
    expect(anchored('private', 'a/private')).toBe(false)
    expect(anchored('drafts', 'drafts')).toBe(true)
    expect(anchored('drafts', 'a/b/drafts')).toBe(false)
    // Without the leading slash the same name matches at any depth.
    const bare = compileExclude(['private'])
    expect(bare('private', 'private')).toBe(true)
    expect(bare('private', 'a/private')).toBe(true)
  })
})
