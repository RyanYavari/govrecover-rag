/**
 * Shared types for the GovCite frontend.
 * Used by ChatInterface, CitationPanel, and the page layout.
 */

/** A source chunk returned by the RAG pipeline via the data-sources stream part. */
export interface Citation {
  content: string;
  source: string;
  page: number | null;
  state: string;
  section: string;
}
