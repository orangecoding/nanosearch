/*
 * Copyright (c) 2026 by Christian Kellner.
 * Licensed under Apache-2.0 with Commons Clause and Attribution/Naming Clause
 */

import { useId, useLayoutEffect, useRef } from 'react'
import { XIcon } from './Icons.jsx'

/**
 * Modal shell shared by the app's dialogs: title, subtitle and a close button
 * in the head, the children below. Escape, a click on the backdrop and the
 * close button all call `onClose`, once each; the dialog goes away when its
 * owner stops rendering it, and the focus goes back to where it was before.
 * Focus starts on the element marked `data-autofocus`, else on the close button.
 * @param {{ title: string, subtitle: string, onClose: () => void, children: import('react').ReactNode }} props
 */
export function Dialog({ title, subtitle, onClose, children }) {
  const dialogRef = useRef(null)
  const backdropPressRef = useRef(false)
  const id = useId()
  const titleId = `${id}-title`
  const subtitleId = `${id}-subtitle`

  // A layout effect, so the cleanup still finds the dialog in the page.
  useLayoutEffect(() => {
    const dialog = dialogRef.current
    // Whatever has the focus now opened the dialog and gets it back on close.
    const opener = document.activeElement
    if (!dialog.open) {
      // showModal gives focus trapping, Escape and the backdrop for free.
      if (typeof dialog.showModal === 'function') dialog.showModal()
      else dialog.setAttribute('open', '')
    }
    const target = dialog.querySelector('[data-autofocus]') ?? dialog.querySelector('button')
    target?.focus()

    return () => {
      // Taking an open modal out of the page skips close(), and with it the
      // step that hands the focus back. Not every browser takes that step, so
      // the opener is focused here as well.
      if (typeof dialog.close === 'function') dialog.close()
      else dialog.removeAttribute('open')
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus()
    }
  }, [])

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      aria-describedby={subtitleId}
      // Close requests other than Escape, such as the back gesture on Android.
      onCancel={(e) => {
        e.preventDefault()
        onClose()
      }}
      onKeyDown={(e) => {
        if (e.key !== 'Escape') return
        // Handled here, so the browser does not also turn it into a `cancel`.
        e.preventDefault()
        onClose()
      }}
      // The panel is the dialog's only child and fills it, so a press whose target
      // is the dialog itself hit the backdrop (or the dialog's scrollbar, which
      // fires no click). Press and release both have to be there: a text selection
      // that starts in the panel and a press on the backdrop let go in the panel
      // both put their click on the dialog. A second click (detail 2) is the rest
      // of a double-click on the button that opened the dialog.
      onMouseDown={(e) => {
        backdropPressRef.current = e.target === e.currentTarget && e.detail <= 1
      }}
      onMouseUp={(e) => {
        if (e.target !== e.currentTarget) backdropPressRef.current = false
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget && backdropPressRef.current) onClose()
      }}
    >
      <div className="dialog-panel">
        <div className="dialog-head">
          <div>
            <h2 id={titleId} className="dialog-title">
              {title}
            </h2>
            <p id={subtitleId} className="dialog-subtitle">
              {subtitle}
            </p>
          </div>
          <button type="button" className="btn btn--ghost btn--icon" aria-label="Close" onClick={onClose}>
            <XIcon size={18} />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  )
}
