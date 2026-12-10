/*
 * Copyright (c) 2026 by Christian Kellner.
 * Licensed under Apache-2.0 with Commons Clause and Attribution/Naming Clause
 */

import { describe, it, expect } from 'vitest'
import { getLastScan } from '../indexer/state.js'

describe('getLastScan', () => {
  // The dialog says nothing about a run until this changes; {0, 0} would read
  // as "the last run skipped nothing" right after a restart.
  it('knows of no scan before one has run', () => {
    expect(getLastScan()).toBeNull()
  })
})
