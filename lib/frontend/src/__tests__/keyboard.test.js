/*
 * Copyright (c) 2026 by Christian Kellner.
 * Licensed under Apache-2.0 with Commons Clause and Attribution/Naming Clause
 */

import { describe, it, expect, afterEach } from 'vitest'
import { shouldIgnoreShortcut } from '../keyboard.js'

/**
 * Presses a key on `target` and returns what a page-wide listener would decide.
 * @param {EventTarget} target
 * @param {string} key
 * @returns {boolean}
 */
function ignoredFor(target, key) {
  let ignored
  const listener = (event) => {
    ignored = shouldIgnoreShortcut(event)
  }
  window.addEventListener('keydown', listener)
  target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }))
  window.removeEventListener('keydown', listener)
  return ignored
}

describe('shouldIgnoreShortcut', () => {
  afterEach(() => document.body.replaceChildren())

  it('lets a plain key on the page through', () => {
    expect(ignoredFor(document.body, 'ArrowRight')).toBe(false)
  })

  it('keeps a key out while a modal dialog is open, also when the focus fell back to the page', () => {
    // Safari can move the focus to the body after a click on plain text in a modal.
    const dialog = document.createElement('dialog')
    document.body.append(dialog)
    dialog.showModal()
    expect(ignoredFor(document.body, 'ArrowRight')).toBe(true)
  })
})
