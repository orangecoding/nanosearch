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
 * @param {string} text
 * @returns {boolean}
 */
function copyWithSelection(text) {
  const area = document.createElement('textarea')
  area.value = text
  area.setAttribute('readonly', '')
  area.style.position = 'fixed'
  area.style.opacity = '0'
  document.body.append(area)
  area.select()
  try {
    return document.execCommand('copy')
  } catch {
    return false
  } finally {
    area.remove()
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
