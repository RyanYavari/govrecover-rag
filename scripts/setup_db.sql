-- GovCite Database Setup Script
-- This script sets up the Supabase (Postgres) database with pgvector extension
-- and creates the documents table for Hybrid Search (Semantic + Keyword)

-- ============================================================================
-- STEP 1: Enable Required Extensions
-- ============================================================================

-- Enable pgvector for vector similarity search
CREATE EXTENSION IF NOT EXISTS vector;

-- Enable pg_trgm for fuzzy text matching (optional but recommended)
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- ============================================================================
-- STEP 2: Create Documents Table
-- ============================================================================

CREATE TABLE IF NOT EXISTS documents (
  -- Primary key (UUID)
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

  -- Document content (the actual text chunk)
  content TEXT NOT NULL,

  -- Metadata stored as JSONB for flexible querying
  -- Expected structure: { state, type, source, page?, section?, parent_section? }
  metadata JSONB NOT NULL,

  -- Dense embedding vector (1536 dimensions for OpenAI text-embedding-3-small)
  embedding vector(1536) NOT NULL,

  -- Searchable text for full-text search (keyword matching)
  -- This is a computed tsvector for BM25-style keyword search
  searchable_text tsvector GENERATED ALWAYS AS (
    to_tsvector('english', content)
  ) STORED,

  -- Timestamp for tracking when documents were inserted
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- ============================================================================
-- STEP 3: Create Indexes for Performance
-- ============================================================================

-- Index for vector similarity search (cosine distance)
-- Uses HNSW (Hierarchical Navigable Small World) algorithm for fast ANN search
CREATE INDEX IF NOT EXISTS documents_embedding_idx
  ON documents
  USING hnsw (embedding vector_cosine_ops);

-- Index for full-text search on searchable_text (keyword search)
CREATE INDEX IF NOT EXISTS documents_searchable_text_idx
  ON documents
  USING gin (searchable_text);

-- Index for metadata filtering (especially important for state filtering)
CREATE INDEX IF NOT EXISTS documents_metadata_idx
  ON documents
  USING gin (metadata jsonb_path_ops);

-- Index for state filtering (most common query pattern)
CREATE INDEX IF NOT EXISTS documents_state_idx
  ON documents
  USING btree ((metadata->>'state'));

-- Index for document type filtering
CREATE INDEX IF NOT EXISTS documents_type_idx
  ON documents
  USING btree ((metadata->>'type'));

-- ============================================================================
-- STEP 4: Create Hybrid Search Function
-- ============================================================================

-- This function implements Hybrid Search by combining:
-- 1. Dense Vector Search (Semantic Similarity via Cosine Distance)
-- 2. Keyword Search (BM25-style Full-Text Search)
-- Results are fused using Reciprocal Rank Fusion (RRF)

CREATE OR REPLACE FUNCTION hybrid_search(
  query_embedding vector(1536),
  query_text text,
  match_count int DEFAULT 20,
  filter_state text DEFAULT NULL
)
RETURNS TABLE (
  id uuid,
  content text,
  metadata jsonb,
  semantic_score float,
  keyword_score float,
  combined_score float
)
LANGUAGE plpgsql
AS $$
BEGIN
  RETURN QUERY
  WITH semantic_search AS (
    SELECT
      d.id,
      d.content,
      d.metadata,
      1 - (d.embedding <=> query_embedding) AS score
    FROM documents d
    WHERE
      CASE
        WHEN filter_state IS NOT NULL THEN d.metadata->>'state' = filter_state
        ELSE TRUE
      END
    ORDER BY d.embedding <=> query_embedding
    LIMIT match_count
  ),
  keyword_search AS (
    SELECT
      d.id,
      d.content,
      d.metadata,
      ts_rank_cd(d.searchable_text, websearch_to_tsquery('english', query_text))::double precision AS score
    FROM documents d
    WHERE
      d.searchable_text @@ websearch_to_tsquery('english', query_text)
      AND CASE
        WHEN filter_state IS NOT NULL THEN d.metadata->>'state' = filter_state
        ELSE TRUE
      END
    ORDER BY score DESC
    LIMIT match_count
  ),
  -- Reciprocal Rank Fusion (RRF)
  combined AS (
    SELECT
      COALESCE(s.id, k.id) AS id,
      COALESCE(s.content, k.content) AS content,
      COALESCE(s.metadata, k.metadata) AS metadata,
      COALESCE(s.score, 0)::double precision AS semantic_score,
      COALESCE(k.score, 0)::double precision AS keyword_score,
      -- RRF formula: sum(1 / (rank + k)) where k=60 is standard
      (COALESCE(1.0 / (ROW_NUMBER() OVER (ORDER BY s.score DESC NULLS LAST) + 60), 0) +
       COALESCE(1.0 / (ROW_NUMBER() OVER (ORDER BY k.score DESC NULLS LAST) + 60), 0))::double precision AS combined_score
    FROM semantic_search s
    FULL OUTER JOIN keyword_search k ON s.id = k.id
  )
  SELECT
    c.id,
    c.content,
    c.metadata,
    c.semantic_score,
    c.keyword_score,
    c.combined_score
  FROM combined c
  ORDER BY c.combined_score DESC
  LIMIT match_count;
END;
$$;

-- ============================================================================
-- STEP 5: Create Helper Function for Simple Vector Search
-- ============================================================================

-- Simpler function for pure semantic search (without keyword fusion)
CREATE OR REPLACE FUNCTION match_documents(
  query_embedding vector(1536),
  match_count int DEFAULT 10,
  filter_state text DEFAULT NULL
)
RETURNS TABLE (
  id uuid,
  content text,
  metadata jsonb,
  similarity float
)
LANGUAGE plpgsql
AS $$
BEGIN
  RETURN QUERY
  SELECT
    d.id,
    d.content,
    d.metadata,
    1 - (d.embedding <=> query_embedding) AS similarity
  FROM documents d
  WHERE
    CASE
      WHEN filter_state IS NOT NULL THEN d.metadata->>'state' = filter_state
      ELSE TRUE
    END
  ORDER BY d.embedding <=> query_embedding
  LIMIT match_count;
END;
$$;

-- ============================================================================
-- VERIFICATION QUERIES (Run these after setup to verify)
-- ============================================================================

-- Check if extensions are enabled
-- SELECT * FROM pg_extension WHERE extname IN ('vector', 'pg_trgm');

-- Check table structure
-- \d documents

-- Check indexes
-- SELECT indexname, indexdef FROM pg_indexes WHERE tablename = 'documents';

-- Test document count
-- SELECT COUNT(*) FROM documents;

-- Test hybrid search (after ingestion)
-- SELECT * FROM hybrid_search(
--   query_embedding := '[0.1, 0.2, ...]'::vector(1536),
--   query_text := 'affidavit requirements',
--   match_count := 5,
--   filter_state := 'FL'
-- );
