/*
 * Copyright (c) 2026 by Christian Kellner.
 * Licensed under Apache-2.0 with Commons Clause and Attribution/Naming Clause
 */

import '@testing-library/jest-dom'

/*
 * The app writes numbers in the visitor's locale, and Node takes its locale from
 * the machine (LANG, LC_ALL). Tests run as if the browser were set to US English,
 * so "12,430 files" reads the same on every machine.
 */
const toLocaleString = Number.prototype.toLocaleString
Number.prototype.toLocaleString = function (locales, options) {
  return toLocaleString.call(this, locales ?? 'en-US', options)
}

/*
 * jsdom has no HTMLDialogElement.showModal() or close(). This stand-in lets the
 * dialog tests take the path every browser takes: a modal dialog, and an Escape
 * that no handler prevented turning into a `cancel` event on the topmost one.
 * Like in a browser, that happens after the key press and its updates are through.
 */
if (typeof HTMLDialogElement.prototype.showModal !== 'function') {
  /** @type {HTMLDialogElement[]} */
  const modals = []

  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute('open', '')
    modals.push(this)
  }

  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute('open')
    const index = modals.indexOf(this)
    if (index !== -1) modals.splice(index, 1)
  }

  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || event.defaultPrevented) return
    queueMicrotask(() => {
      const dialog = modals.findLast((d) => d.isConnected && d.hasAttribute('open'))
      if (dialog && dialog.dispatchEvent(new Event('cancel', { cancelable: true }))) dialog.close()
    })
  })
}
