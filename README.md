# GovRecover Compliance Engine

A deterministic RAG (Retrieval-Augmented Generation) system for querying state-specific unclaimed property law. Built with strict citation requirements to ensure every answer traces back to a specific page and section of a state manual.

See [ARCHITECTURE.md](./ARCHITECTURE.md) for detailed system design.

## Tech Stack

- **Framework:** Next.js 14 (App Router) + TypeScript
- **UI:** Shadcn/UI + Tailwind CSS
- **Streaming:** Vercel AI SDK
- **Database:** Supabase (Postgres + pgvector)
- **Embeddings:** OpenAI `text-embedding-3-small`
- **LLM:** GPT-4o-mini
- **PDF Parsing:** LlamaParse (LlamaCloud)
- **Reranking:** Cohere Rerank API

## Prerequisites

- Node.js 18+
- A Supabase project with `pgvector` enabled
- API keys for OpenAI, Cohere, and LlamaCloud

## Setup

1. **Install dependencies:**

   ```bash
   npm install
   ```

2. **Configure environment variables:**

   Copy the example file and fill in your keys:

   ```bash
   cp .env.example .env.local
   ```

3. **Set up the database:**

   Enable the `pgvector` extension in your Supabase project and create the `documents` table. See `ARCHITECTURE.md` for the schema.

4. **Ingest PDF documents:**

   Place state compliance PDFs in the `data/` directory (filenames should start with the 2-letter state code, e.g. `FL_Guide.pdf`), then run:

   ```bash
   npm run ingest
   ```

5. **Start the dev server:**

   ```bash
   npm run dev
   ```

   Open [http://localhost:3000](http://localhost:3000).

## Project Structure

```
app/
  api/chat/route.ts    # RAG pipeline (query expansion, hybrid search, rerank, stream)
  api/pdf/route.ts     # Serves PDFs from data/ for in-app viewing
  page.tsx             # Main UI layout
components/
  chat-interface.tsx   # Chat UI with inline citation badges
  citation-panel.tsx   # Source document sidebar + PDF viewer
  ui/                  # Shadcn/UI primitives (button, badge, dialog, etc.)
lib/
  supabase.ts          # Supabase client (server-side only)
  types.ts             # Shared Citation interface
  utils.ts             # Tailwind cn() utility
scripts/
  ingest.ts            # PDF ingestion pipeline (LlamaParse -> chunk -> embed -> Supabase)
data/
  *.pdf                # State compliance manuals
```

## Scripts

| Command | Description |
|---------|-------------|
| `npm run dev` | Start development server |
| `npm run build` | Production build |
| `npm run ingest` | Run PDF ingestion pipeline |
| `npm run lint` | Run ESLint |
