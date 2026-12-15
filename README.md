<p align="center">
  <img src="media/banner.png" alt="nanosearch: full-text search for your local folders. A search for 'warranty' finds a PDF manual, a receipt read by OCR and a Markdown note." width="100%">
</p>

<p align="center">
  <img src="https://github.com/orangecoding/nanosearch/actions/workflows/ci.yml/badge.svg" alt="Tests" />
  <img src="https://img.shields.io/badge/license-Apache--2.0-blue" alt="License" />
  <img src="https://github.com/orangecoding/nanosearch/actions/workflows/docker.yml/badge.svg" alt="Docker" />
</p>

<p align="center">
  <a href="#quick-start">Quick start</a> ·
  <a href="#docker">Docker</a> ·
  <a href="#configuration">Configuration</a> ·
  <a href="#mcp-server">MCP server</a> ·
  <a href="#ocr">OCR</a> ·
  <a href="#development">Development</a>
</p>

nanosearch is a web-based full-text search for local directories. Point it at your folders, let it build an index once, then search everything from the browser. No bullshit, and really light: one Node process and one SQLite file.

![How it works: point it at your folders, build the index once, then search in the browser or from Claude](media/how-it-works.png)

## What you get

### Search

- Full-text search on SQLite FTS5 with BM25 ranking and highlighted snippets.
- Prefix matching is on by default, so `doc` also finds `documents`. The **Exact match** switch limits it to whole words.
- A query builder for when plain search isn't enough. Combine words with AND or OR, exclude others, and it tells you in plain words (and as the raw FTS query) what you are searching for.
- Works from the keyboard: `/` jumps to the search box, the arrow keys move through the results and from file to file in the preview, `N` goes to the next hit, `Esc` closes the preview.

### Indexing

- Reads PDF, Word (DOCX), RTF, HTML, Markdown and plain text formats like TXT, CSV, JSON, YAML, XML or LOG. JPG, PNG and TIFF go through OCR. Only extensions listed in `EXTENSIONS` are indexed.
- OCR for scanned PDFs and images, German and English (Tesseract.js locally, the Tesseract CLI in Docker).
- Re-indexing is incremental and based on content hashes, so only new or edited files get extracted again. Moved and renamed files are recognised by their content and re-linked without reading them a second time.
- Re-indexing asks first: **Update** (only what changed) or **Full reset** (rebuild everything). An automatic re-scan every few hours is optional, see `RESCAN_INTERVAL_HOURS`.
- Live progress while indexing, with a time estimate. Closing the tab does not stop the run.
- **Settings** in the header shows which folders, file types and exclude patterns are active. That usually answers "why can't I find this file?" without a look at the server.

### Preview

- PDFs, images, Markdown, HTML (sandboxed) and text files open right in the browser.
- In Markdown and text files every hit is highlighted and you can jump from one to the next.
- Word files can't be shown by a browser, those you download.

### Claude

- A built-in MCP server, so Claude can search your documents, narrow the hits down with you and hand you a link that opens the file in nanosearch. More in [MCP server](#mcp-server).

> [!IMPORTANT]
> There is no login. nanosearch listens on `127.0.0.1` unless you tell it otherwise, so only open it up on a network you trust.

## Screenshots

| Search                       | Query builder                       |
| ---------------------------- | ----------------------------------- |
| ![Search](media/screen1.png) | ![Query builder](media/screen3.png) |

![Preview](media/screen2.png)

## Quick start

You need Node 22 or newer.

```bash
# 1. Install dependencies and download the Tesseract language data (~25 MB, once)
yarn inst

# 2. Configure: at least set SEARCH_DIRS to the folders you want to search
cp .env.example .env

# 3. Build the frontend and start the app
yarn start
```

Open `http://localhost:3000`, click **Create index**, then search.

Scanned PDFs need one more tool on bare metal (`pdftoppm`), see [Scanned PDFs](#scanned-pdfs).

## Docker

```bash
# 1. Configure
cp .env.example .env

# 2. Add a volume mount to docker-compose.yml for each directory in SEARCH_DIRS
#    See the comment block in docker-compose.yml

# 3. Start
docker compose up -d
```

Open `http://localhost:3000`, click **Create index**, then search.

The compose file sets `HOST=0.0.0.0` and `OCR_BACKEND=cli` and keeps the database in `./db` on the host. Paths inside the container have to match the host paths you put in `SEARCH_DIRS`.

> [!WARNING]
> Docker publishes the port on every interface of your machine, so the app is reachable from your network. If it should stay on this machine, change the port line to `'127.0.0.1:${PORT:-3000}:${PORT:-3000}'`.

## Configuration

Everything is set through environment variables, or a `.env` file at the project root. A variable that is already set in the environment wins over `.env`.

| Variable                | Default              | Description                                                                               |
| ----------------------- | -------------------- | ----------------------------------------------------------------------------------------- |
| `SEARCH_DIRS`           | _(required)_         | Comma-separated list of directories to index. A relative path starts at the project root. |
| `DB_PATH`               | `./db/nanosearch.db` | Path to the SQLite database file. A relative path starts at the project root.             |
| `OCR_BACKEND`           | `js`                 | `js` (Tesseract.js) or `cli` (Tesseract CLI)                                              |
| `PORT`                  | `3000`               | Backend port                                                                              |
| `HOST`                  | `127.0.0.1`          | Interface to listen on. `0.0.0.0` exposes the unauthenticated API to your network.        |
| `LOG_LEVEL`             | `info`               | Pino log level                                                                            |
| `RESCAN_INTERVAL_HOURS` | `0`                  | Automatically re-scan and re-index new/changed files every X hours. `0` disables it.      |
| `EXTENSIONS`            | _(see .env.example)_ | Complete list of extensions to index. Nothing is indexed unless listed here.              |
| `EXCLUDE`               | _(empty)_            | Comma-separated glob patterns for files and folders to skip. See below.                   |

A few things worth knowing:

- The example list in `.env.example` leaves out `.html`, `.jpg` and `.png`. Add them to `EXTENSIONS` if you want web pages or photos in the index. An extension nanosearch has no extractor for is read as plain text.
- After changing `SEARCH_DIRS`, pick **Full reset** in the Re-index dialog.
- The values of `SEARCH_DIRS`, `EXTENSIONS` and `EXCLUDE` the server runs with are shown in the **Index** tab of **Settings** in the header. `GET /api/status` returns them to everyone who can open nanosearch, exclude patterns included. No other variable leaves the server.

### Excluding files and folders

Every directory in `SEARCH_DIRS` is indexed with all of its subfolders. A folder that sits inside another one from the list is still read only once, and it is indexed even if an `EXCLUDE` pattern matches its name. Use `EXCLUDE` to leave parts of that tree out without touching the files themselves:

```bash
EXCLUDE=_*,@Recycle,Archive/old,*.draft.txt
```

- A pattern **without** `/` is matched against the name of every file and folder, at any depth. `_*` skips every folder or file whose name starts with an underscore.
- A pattern **with** `/` is matched against the path relative to the search directory. `Archive/old` skips that one folder, `**/drafts` skips every folder named `drafts`.
- `*` matches anything except `/`, `**` also matches `/`, `?` matches one character. Matching is case-insensitive.
- A folder that matches is skipped together with everything below it. Hidden folders (names starting with `.`) are always skipped.
- Files that were indexed before and are now excluded disappear from the index on the next update.
- The **Index** tab of **Settings** shows how many folders and files the last run skipped because of `EXCLUDE`. A skipped folder counts once, whatever is inside it, and a file only counts if its extension is listed in `EXTENSIONS`. The numbers live in memory, so after a restart the line is missing until the next run.
- In a `.env` file, put the value in double quotes if it contains `#` (`EXCLUDE="#*,_*"`). Otherwise the rest of the line is read as a comment.

## MCP server

nanosearch serves an MCP server at `/mcp`, so Claude Code (or any other MCP client) can search your documents. **Settings → MCP** has the command that adds it to Claude Code, the access token and a switch per tool.

| Tool                | What it does                                                                                                                                    |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `search_documents`  | Full-text search with filters: words that must, may or must not appear, file types, folder, last change. Returns file names, paths and snippets |
| `get_document_link` | A link to `/?file=<path>` that opens one document in the viewer, with the search words highlighted                                              |
| `read_document`     | Sends the extracted text of one document to the assistant                                                                                       |

All tools are on by default. The usual flow: Claude searches, narrows the list down with you, asks which file you mean and gives you the link.

**`read_document` never reads without your OK.** Claude is told to ask first and name every document. On top of that, nanosearch itself asks you to confirm each read through the client's own dialog (MCP elicitation), which the model can't answer for you. A client that can't show such a dialog gets no document text at all. Claude Code can.

The token protects `/mcp` only. The web UI and its API have no login, so anyone who can open nanosearch can also read the token there. If it leaked, rotate it in Settings; every client then needs the new command.

Links point at the address the client used to reach nanosearch. Behind a reverse proxy, pass `X-Forwarded-Host` and `X-Forwarded-Proto`.

## OCR

| Backend | How                                      | When to use                              |
| ------- | ---------------------------------------- | ---------------------------------------- |
| `js`    | Tesseract.js (pure Node, no system deps) | Bare metal and development (default)     |
| `cli`   | System `tesseract` binary                | Docker (set by the compose file), faster |

Both backends recognise German and English at the same time (`deu+eng`).

### Scanned PDFs

Tesseract can't read PDF files. So a PDF without a text layer is rasterized page by page with `pdftoppm` (poppler) before OCR runs. The Docker image ships `poppler-utils`; on bare metal install it once:

```bash
brew install poppler          # macOS
apt-get install poppler-utils # Debian/Ubuntu
```

If `pdftoppm` is missing, scanned PDFs are skipped with a warning. All other files are indexed as usual.

## Development

You need Node 22 or newer.

```bash
# 1. Install dependencies and download the Tesseract language data (~25 MB, once)
yarn inst

# 2. Configure
cp .env.example .env

# 3. Start the backend with auto-reload (terminal 1)
yarn --cwd lib/backend dev

# 4. Start the Vite dev server for the frontend (terminal 2)
yarn dev
```

Open `http://localhost:5173`, click **Create index**, then search. Vite forwards `/api` to `127.0.0.1:3000`, so leave `PORT` at `3000` while you develop.

`yarn test` runs the backend and frontend tests, `yarn lint` runs ESLint.

## License

Apache-2.0, see [LICENSE](LICENSE). Made by [Christian Kellner](https://orange-coding.net/).
