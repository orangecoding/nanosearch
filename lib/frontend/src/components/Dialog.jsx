/*
 * Copyright (c) 2026 by Christian Kellner.
 * Licensed under Apache-2.0 with Commons Clause and Attribution/Naming Clause
 */

import { useEffect, useId, useRef } from 'react'
import { XIcon } from './Icons.jsx'

/**
 * Modal shell shared by the app's dialogs: title, subtitle and a close button
 * in the head, the children below. Escape, a click on the backdrop and the
 * close button all call `onClose`; the dialog goes away when its owner stops
 * rendering it.
 * Focus starts on the element marked `data-autofocus`, else on the close button.
 * @param {{ title: string, subtitle: string, onClose: () => void, children: import('react').ReactNode }} props
 */
export function Dialog({ title, subtitle, onClose, children }) {
  const dialogRef = useRef(null)
  const pressedBackdropRef = useRef(false)
  const id = useId()
  const titleId = `${id}-title`
  const subtitleId = `${id}-subtitle`

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog || dialog.open) return
    // showModal gives focus trapping, Escape and the backdrop for free.
    if (typeof dialog.showModal === 'function') dialog.showModal()
    else dialog.setAttribute('open', '')
    // Without showModal nothing moves the focus into the dialog, and Escape only
    // reaches it from the inside.
    const target = dialog.querySelector('[data-autofocus]') ?? dialog.querySelector('button')
    target?.focus()
  }, [])

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      aria-describedby={subtitleId}
      onCancel={(e) => {
        e.preventDefault()
        onClose()
      }}
      onKeyDown={(e) => e.key === 'Escape' && onClose()}
      // The panel has to stay the dialog's only child and fill it: a press whose
      // target is the dialog itself can then only have hit the backdrop. The press
      // is what counts, because a text selection that started in the panel and is
      // let go outside of it reports the dialog as the target of its click as well.
      onMouseDown={(e) => {
        pressedBackdropRef.current = e.target === e.currentTarget
      }}
      onClick={(e) => e.target === e.currentTarget && pressedBackdropRef.current && onClose()}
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
