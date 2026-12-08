/*
 * Copyright (c) 2026 by Christian Kellner.
 * Licensed under Apache-2.0 with Commons Clause and Attribution/Naming Clause
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import * as realFs from 'node:fs/promises'

vi.mock('mammoth', () => ({
  default: { extractRawText: vi.fn() },
}))

vi.mock('../indexer/ocr/index.js', () => ({
  getOcrBackend: vi.fn(),
}))

vi.mock('../indexer/ocr/pdf.js', () => ({
  recognizePdf: vi.fn(),
}))

vi.mock('pdf-parse/lib/pdf-parse.js', () => ({
  default: vi.fn(),
}))

// Mock node:fs/promises so we can control readFile in the pdf extractor.
// We use vi.importActual to preserve real implementations for writeFile/unlink
// used in the text extractor test.
vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal()
  return {
    ...actual,
    readFile: vi.fn(actual.readFile),
  }
})

import mammoth from 'mammoth'
import { getOcrBackend } from '../indexer/ocr/index.js'
import { recognizePdf } from '../indexer/ocr/pdf.js'
import pdfParse from 'pdf-parse/lib/pdf-parse.js'
import { readFile } from 'node:fs/promises'

import { extract as extractText } from '../indexer/extractors/text.js'
import { extract as extractRtf } from '../indexer/extractors/rtf.js'
import { extract as extractDocx } from '../indexer/extractors/docx.js'
import { extract as extractPdf } from '../indexer/extractors/pdf.js'
import { extract as extractImage } from '../indexer/extractors/image.js'

describe('text extractor', () => {
  it('reads file content as utf-8', async () => {
    const tmp = join(tmpdir(), `nanosearch-test-${Date.now()}.txt`)
    await realFs.writeFile(tmp, 'hello from txt')
    const content = await extractText(tmp)
    expect(content).toBe('hello from txt')
    await realFs.unlink(tmp)
  })
})

describe('rtf extractor', () => {
  it('returns the document text without control words, font tables or metadata', async () => {
    const tmp = join(tmpdir(), `nanosearch-test-${Date.now()}.rtf`)
    await realFs.writeFile(
      tmp,
      String.raw`{\rtf1\ansi\deff0{\fonttbl{\f0 Helvetica;}}{\colortbl;\red0\green0\blue0;}{\*\generator Foo;}` +
        String.raw`\pard\f0\fs24 Hallo \b Welt\b0 , Gr\'fc\'dfe \{x\}\par Zweite Zeile\par}`,
    )
    const content = await extractRtf(tmp)
    await realFs.unlink(tmp)

    expect(content).toBe('Hallo Welt, Gr\xfc\xdfe {x}\nZweite Zeile')
  })

  it.each([
    ['LF', '\n'],
    ['CRLF', '\r\n'],
  ])('keeps paragraphs that end in a backslash before the line break (TextEdit style, %s)', async (_, nl) => {
    const tmp = join(tmpdir(), `nanosearch-test-${Date.now()}.rtf`)
    const rtf = [
      String.raw`{\rtf1\ansi\ansicpg1252\cocoartf2907`,
      String.raw`\cocoatextscaling0\cocoaplatform0{\fonttbl\f0\fswiss\fcharset0 Helvetica;}`,
      String.raw`{\colortbl;\red255\green255\blue255;}`,
      String.raw`\pard\tx560\pardirnatural\partightenfactor0`,
      '',
      '\\f0\\fs24 \\cf0 Care notes\\',
      '\\',
      'Clean the burrs.\\',
      String.raw`Grind finer for espresso, a path like C:\\temp stays.}`,
    ].join(nl)
    await realFs.writeFile(tmp, rtf)
    const content = await extractRtf(tmp)
    await realFs.unlink(tmp)

    expect(content).toBe('Care notes\n\nClean the burrs.\nGrind finer for espresso, a path like C:\\temp stays.')
  })

  it('ignores line breaks of the source, also where one ends a control word', async () => {
    const tmp = join(tmpdir(), `nanosearch-test-${Date.now()}.rtf`)
    await realFs.writeFile(tmp, '{\\rtf1\\ansi\n\\f0 Hallo \\b\nWelt\\b0\n und mehr\\par\nNeue Zeile}')
    const content = await extractRtf(tmp)
    await realFs.unlink(tmp)

    expect(content).toBe('Hallo Welt und mehr\nNeue Zeile')
  })
})

describe('docx extractor', () => {
  beforeEach(() => {
    mammoth.extractRawText.mockResolvedValue({ value: 'docx content here' })
  })

  it('extracts text via mammoth', async () => {
    const content = await extractDocx('/fake/doc.docx')
    expect(content).toBe('docx content here')
    expect(mammoth.extractRawText).toHaveBeenCalledWith({ path: '/fake/doc.docx' })
  })
})

describe('pdf extractor', () => {
  beforeEach(() => {
    recognizePdf.mockReset()
    readFile.mockResolvedValue(Buffer.from('fake pdf bytes'))
  })

  afterEach(() => {
    readFile.mockReset()
  })

  it('returns native text when pdf-parse/lib/pdf-parse.js returns substantial content', async () => {
    pdfParse.mockResolvedValue({ text: 'a'.repeat(100) })
    const content = await extractPdf('/fake/doc.pdf')
    expect(content).toBe('a'.repeat(100))
    expect(recognizePdf).not.toHaveBeenCalled()
  })

  it('returns short native text without falling back to OCR', async () => {
    pdfParse.mockResolvedValue({ text: 'tiny' })
    const content = await extractPdf('/fake/short.pdf')
    expect(content).toBe('tiny')
    expect(recognizePdf).not.toHaveBeenCalled()
  })

  it('falls back to rasterizing OCR when pdf-parse returns no text', async () => {
    pdfParse.mockResolvedValue({ text: '' })
    recognizePdf.mockResolvedValue('ocr result')
    const content = await extractPdf('/fake/scanned.pdf')
    expect(content).toBe('ocr result')
    expect(recognizePdf).toHaveBeenCalledWith('/fake/scanned.pdf')
  })

  it('falls back to OCR when pdf-parse throws', async () => {
    pdfParse.mockRejectedValue(new Error('bad XRef entry'))
    recognizePdf.mockResolvedValue('ocr result')
    const content = await extractPdf('/fake/broken.pdf')
    expect(content).toBe('ocr result')
    expect(recognizePdf).toHaveBeenCalledWith('/fake/broken.pdf')
  })

  it('resolves to an empty string when OCR is unavailable instead of throwing', async () => {
    pdfParse.mockResolvedValue({ text: '   ' })
    recognizePdf.mockResolvedValue('')
    await expect(extractPdf('/fake/scanned.pdf')).resolves.toBe('')
  })
})

describe('image extractor', () => {
  const mockOcr = { recognize: vi.fn() }

  beforeEach(() => {
    getOcrBackend.mockResolvedValue(mockOcr)
    mockOcr.recognize.mockResolvedValue('text from image')
  })

  it('delegates to OCR backend', async () => {
    const content = await extractImage('/fake/photo.jpg')
    expect(content).toBe('text from image')
    expect(mockOcr.recognize).toHaveBeenCalledWith('/fake/photo.jpg')
  })
})
