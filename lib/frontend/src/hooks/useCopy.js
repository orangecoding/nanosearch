/*
 * Copyright (c) 2026 by Christian Kellner.
 * Licensed under Apache-2.0 with Commons Clause and Attribution/Naming Clause
 */

import { useCallback, useEffect, useRef, useState } from 'react'

/** How long "Copied" or "Copy failed" stays before the button reads "Copy" again. */
const FEEDBACK_MS = 1600

/**
 * Copies text through a temporary selection, for browsers that refuse the
 * Clipboard API (it needs a secure context, which a LAN address over http is not).
 *
 * While a modal dialog is open, everything outside it is inert: a field in
 * the body cannot take the focus, and the copy would take whatever the page
 * has selected instead (nothing, or text the user marked). So the field goes
 * into the open dialog, and nothing counts as copied unless it got the focus.
 * @param {string} text
 * @returns {boolean}
 */
function copyWithSelection(text) {
  const previous = document.activeElement
  const host = [...document.querySelectorAll('dialog[open]')].at(-1) ?? document.body
  const area = document.createElement('textarea')
  area.value = text
  area.setAttribute('readonly', '')
  area.style.position = 'fixed'
  area.style.opacity = '0'
  host.append(area)
  area.focus({ preventScroll: true })
  area.select()
  try {
    return document.activeElement === area && document.execCommand('copy')
  } catch {
    return false
  } finally {
    area.remove()
    if (previous instanceof HTMLElement) previous.focus({ preventScroll: true })
  }
}

/**
 * Copies text to the clipboard and says for a moment how it went.
 * `reset` goes back to 'idle' right away, e.g. when the thing to copy changed.
 * @returns {{ state: 'idle' | 'done' | 'failed', copy: (text: string) => Promise<void>, reset: () => void }}
 */
export function useCopy() {
  const [state, setState] = useState('idle')
  const timer = useRef(null)

  const copy = useCallback(async (text) => {
    let ok
    try {
      await navigator.clipboard.writeText(text)
      ok = true
    } catch {
      ok = copyWithSelection(text)
    }
    setState(ok ? 'done' : 'failed')
    clearTimeout(timer.current)
    timer.current = setTimeout(() => setState('idle'), FEEDBACK_MS)
  }, [])

  const reset = useCallback(() => setState('idle'), [])

  useEffect(() => () => clearTimeout(timer.current), [])

  return { state, copy, reset }
}
