# Data Directory

Place your PDF files here for ingestion.

## File Naming Convention

Name your PDF files with the state code as a prefix:

- `FL_Claimant_Guide.pdf` → Florida
- `CA_Holder_Reporting_Manual.pdf` → California
- `TX_Unclaimed_Property_Guide.pdf` → Texas

The ingestion script will automatically extract the state code from the filename.

## Running Ingestion

After adding PDFs to this directory, run:

```bash
npm run ingest
```

This will:
1. Parse PDFs using LlamaParse (preserves markdown structure)
2. Chunk content using MarkdownNodeParser
3. Generate embeddings using OpenAI
4. Upload to Supabase with metadata

## Before Running

Make sure you have:
1. Set up your Supabase database (run `scripts/setup_db.sql`)
2. Configured all API keys in `.env.local`
