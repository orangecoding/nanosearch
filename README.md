# nanosearch

<p align="center">

<a href="https://orange-coding.net/">
<picture>
  <img alt="Logo" src="https://github.com/orangecoding/nanosearch/blob/master/media/logo.png" width="200">
</picture>
</a>
</p>

A web-based full-text search tool for local directories. Easy indexing of your files, then search them instantly via a browser. Without bullshit, extremely lightweight.

<p align="center">
  <img src="https://github.com/orangecoding/nanosearch/actions/workflows/ci.yml/badge.svg" alt="Tests" />
  <img src="https://img.shields.io/badge/license-Apache--2.0-blue" alt="License" />
  <img src="https://github.com/orangecoding/nanosearch/actions/workflows/docker.yml/badge.svg" alt="Docker" />
</p>

---

## Features

- Full-text search with SQLite FTS5 (BM25 ranking, highlighted snippets)
- Incremental re-indexing driven by content hashes, only genuinely new or edited files are processed
- Moved and renamed files are detected by content and re-linked without re-extracting them
- OCR for scanned PDFs and images (Tesseract.js locally, Tesseract CLI in Docker)
- Supports all sorts of files, e.g. PDF, DOCX, TXT, Markdown, JPG, PNG, TIFF
- Real-time indexing progress
- Rendering your files directly in the browser if possible

---

## Screenshots

| Search                       | Rendering View                       |
| ---------------------------- | ------------------------------------ |
| ![Search](media/screen1.png) | ![Rendering View](media/screen2.png) |

---

# Quick Start

## "Bare Metal"

**Prerequisites:** Node 22

```bash
# 1. Install dependencies + download Tesseract language data (~25 MB, once)
yarn inst

# 2. Configure
cp .env.example .env

# 4. Start the app
yarn start
```

Open `http://localhost:3000`, click **Create Index**, then search.

## Development

**Prerequisites:** Node 22

```bash
# 1. Install dependencies + download Tesseract language data (~25 MB, once)
yarn inst

# 2. Configure
cp .env.example .env

# 3. Start the backend (Terminal 1)
cd lib/backend
node --no-deprecation --watch src/server.js

# 4. Start the frontend (Terminal 2)
yarn dev
```

Open `http://localhost:5173`, click **Create Index**, then search.

---

## Docker

```bash
# 2. Configure
cp .env.example .env

# 2. Add volume mounts to docker-compose.yml for each directory in SEARCH_DIRS
# See the comment block in docker-compose.yml

# 3. Start
docker compose up -d
```

Open `http://localhost:3000`, click **Create Index**, then search.

---

## Configuration

All options are set via environment variables (or `.env` at the project root):

| Variable                | Default              | Description                                                                          |
| ----------------------- | -------------------- | ------------------------------------------------------------------------------------ |
| `SEARCH_DIRS`           | _(required)_         | Comma-separated list of directories to index                                         |
| `DB_PATH`               | `./db/nanosearch.db` | Path to the SQLite database file                                                     |
| `OCR_BACKEND`           | `js`                 | `js` (Tesseract.js) or `cli` (Tesseract CLI)                                         |
| `PORT`                  | `3000`               | Backend port                                                                         |
| `HOST`                  | `127.0.0.1`          | Interface to listen on. `0.0.0.0` exposes the unauthenticated API to your network.   |
| `LOG_LEVEL`             | `info`               | Pino log level                                                                       |
| `RESCAN_INTERVAL_HOURS` | `0`                  | Automatically re-scan and re-index new/changed files every X hours. `0` disables it. |
| `EXTENSIONS`            | _(see .env.example)_ | Complete list of extensions to index. Nothing is indexed unless listed here.         |
| `EXCLUDE`               | _(empty)_            | Comma-separated glob patterns for files and folders to skip. See below.              |

### Excluding files and folders

Every directory in `SEARCH_DIRS` is indexed including all of its subfolders. Use `EXCLUDE` to leave parts of that tree out without touching the files themselves:

```bash
EXCLUDE=_*,@Recycle,Archive/old,*.draft.txt
```

- A pattern **without** `/` is matched against the name of every file and folder, at any depth (`_*` skips every folder or file whose name starts with an underscore).
- A pattern **with** `/` is matched against the path relative to the search directory (`Archive/old` skips that one folder, `**/drafts` skips every folder named `drafts`).
- `*` matches anything except `/`, `**` also matches `/`, `?` matches one character. Matching is case-insensitive.
- A folder that matches is skipped together with everything below it. Hidden folders (names starting with `.`) are always skipped.
- Files that were indexed before and are now excluded disappear from the index on the next update.
- In a `.env` file, put the value in double quotes if it contains `#` (`EXCLUDE="#*,_*"`), otherwise the rest of the line is read as a comment.

---

## OCR Backends

| Backend | How                                      | When to use              |
| ------- | ---------------------------------------- | ------------------------ |
| `js`    | Tesseract.js (pure Node, no system deps) | Local development        |
| `cli`   | System `tesseract` binary                | Docker (default), faster |

Both backends recognise German and English simultaneously (`deu+eng`).

### Scanned PDFs

Tesseract cannot read PDF files, so a PDF without a text layer is rasterized page by page
with `pdftoppm` (poppler) before OCR runs. The Docker image ships `poppler-utils`; on bare
metal install it once:

```bash
brew install poppler          # macOS
apt-get install poppler-utils # Debian/Ubuntu
```

If `pdftoppm` is missing, scanned PDFs are simply skipped with a warning; all other files
are indexed as usual.
