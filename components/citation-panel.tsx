'use client';

import { useState, useEffect, useRef } from 'react';
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from '@/components/ui/sheet';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Badge } from '@/components/ui/badge';
import { ScrollArea } from '@/components/ui/scroll-area';
import {
  FileText,
  MapPin,
  BookOpen,
  ExternalLink,
  Layers,
  TrendingUp,
  AlertCircle,
} from 'lucide-react';
import type { Citation } from '@/lib/types';

// ---------------------------------------------------------------------------
// Props
// ---------------------------------------------------------------------------

interface CitationPanelProps {
  open: boolean;
  onClose: () => void;
  citation: Citation | null;
  allSources: Citation[];
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Format a relevance score as a percentage string. */
function formatScore(score: number): string {
  return `${Math.round(score * 100)}%`;
}

/** Check whether two citations refer to the same chunk. */
function isSameCitation(a: Citation | null, b: Citation): boolean {
  if (!a) return false;
  return (
    a.source === b.source &&
    a.page === b.page &&
    a.rank === b.rank
  );
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export default function CitationPanel({
  open,
  onClose,
  citation,
  allSources,
}: CitationPanelProps) {
  const [pdfOpen, setPdfOpen] = useState(false);
  const [pdfSource, setPdfSource] = useState<string | null>(null);
  const [pdfError, setPdfError] = useState(false);
  const activeRef = useRef<HTMLDivElement>(null);

  // Scroll the highlighted chunk into view when the panel opens or the
  // active citation changes.
  useEffect(() => {
    if (open && activeRef.current) {
      // Small delay to let the sheet animation finish
      const timer = setTimeout(() => {
        activeRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }, 150);
      return () => clearTimeout(timer);
    }
  }, [open, citation]);

  const openPdf = (source: string) => {
    setPdfSource(source);
    setPdfError(false);
    setPdfOpen(true);
  };

  const pdfUrl = pdfSource
    ? `/api/pdf?file=${encodeURIComponent(pdfSource)}`
    : null;

  // Sort sources by rank (ascending = highest priority first)
  const sortedSources = [...allSources].sort((a, b) => a.rank - b.rank);

  return (
    <>
      <Sheet open={open} onOpenChange={(isOpen) => !isOpen && onClose()}>
        <SheetContent className="w-full sm:max-w-lg p-0 flex flex-col">
          <SheetHeader className="px-6 pt-6 pb-4 border-b border-border">
            <SheetTitle className="flex items-center gap-2 text-primary">
              <FileText className="h-5 w-5" />
              Source Documents
            </SheetTitle>
            <SheetDescription>
              Retrieved from state compliance manuals
            </SheetDescription>
          </SheetHeader>

          {sortedSources.length > 0 ? (
            <div className="flex flex-col flex-1 overflow-hidden">
              {/* ---- RAG Pipeline summary bar ---- */}
              <div className="px-6 py-3 bg-muted/50 border-b border-border flex items-center gap-2 text-xs text-muted-foreground">
                <Layers className="h-3.5 w-3.5" />
                <span>
                  RAG Pipeline &mdash; Top{' '}
                  <span className="font-semibold text-foreground">
                    {sortedSources.length}
                  </span>{' '}
                  chunks retrieved &amp; reranked
                </span>
              </div>

              {/* ---- Chunk list ---- */}
              <ScrollArea className="flex-1">
                <div className="divide-y divide-border">
                  {sortedSources.map((src) => {
                    const isActive = isSameCitation(citation, src);
                    return (
                      <div
                        key={`chunk-${src.rank}`}
                        ref={isActive ? activeRef : undefined}
                        className={`px-6 py-4 space-y-3 transition-colors ${
                          isActive
                            ? 'bg-primary/5 border-l-2 border-l-primary'
                            : 'hover:bg-muted/30'
                        }`}
                      >
                        {/* ---- Rank indicator + PDF link ---- */}
                        <div className="flex items-start justify-between gap-2">
                          <div className="space-y-1.5 min-w-0">
                            {/* Clickable PDF filename */}
                            <button
                              onClick={() => openPdf(src.source)}
                              className="flex items-center gap-2 text-sm text-primary hover:underline cursor-pointer group"
                            >
                              <BookOpen className="h-4 w-4 shrink-0 text-primary" />
                              <span className="font-medium truncate">
                                {src.source}
                              </span>
                              <ExternalLink className="h-3 w-3 shrink-0 opacity-0 group-hover:opacity-100 transition-opacity" />
                            </button>

                            {/* Metadata row: state pin + page */}
                            <div className="flex flex-wrap items-center gap-2">
                              {src.state && (
                                <Badge variant="outline" className="gap-1 text-xs">
                                  <MapPin className="h-3 w-3" />
                                  {src.state}
                                </Badge>
                              )}
                              {src.page !== null && (
                                <Badge variant="outline" className="text-xs">
                                  Page {src.page}
                                </Badge>
                              )}
                              {src.section && (
                                <Badge variant="secondary" className="text-xs">
                                  {src.section}
                                </Badge>
                              )}
                            </div>
                          </div>

                          {/* Rank + relevance badge */}
                          <div className="flex flex-col items-end gap-1 shrink-0">
                            <Badge
                              variant="outline"
                              className="gap-1 font-mono text-xs"
                            >
                              #{src.rank}
                            </Badge>
                            {src.relevanceScore > 0 && (
                              <Badge
                                variant="secondary"
                                className="gap-1 text-xs"
                              >
                                <TrendingUp className="h-3 w-3" />
                                {formatScore(src.relevanceScore)}
                              </Badge>
                            )}
                          </div>
                        </div>

                        {/* ---- Chunk content ---- */}
                        <div className="prose prose-sm max-w-none text-foreground">
                          <pre className="whitespace-pre-wrap font-[family-name:var(--font-geist-sans)] text-sm leading-relaxed bg-transparent p-0 m-0 border-none">
                            {src.content}
                          </pre>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </ScrollArea>
            </div>
          ) : (
            <div className="flex-1 flex items-center justify-center text-muted-foreground text-sm">
              No citation selected.
            </div>
          )}
        </SheetContent>
      </Sheet>

      {/* ---- PDF Viewer Modal ---- */}
      <Dialog open={pdfOpen} onOpenChange={setPdfOpen}>
        <DialogContent className="max-w-5xl w-[90vw] h-[85vh] p-0 flex flex-col overflow-hidden">
          <DialogHeader className="px-6 pt-5 pb-3 border-b border-border shrink-0">
            <DialogTitle className="flex items-center gap-2 text-sm">
              <FileText className="h-4 w-4 text-primary" />
              {pdfSource}
            </DialogTitle>
          </DialogHeader>
          {pdfUrl && !pdfError && (
            <iframe
              src={pdfUrl}
              className="flex-1 w-full border-0"
              title={`PDF viewer: ${pdfSource}`}
              onError={() => setPdfError(true)}
            />
          )}
          {pdfError && (
            <div className="flex-1 flex flex-col items-center justify-center gap-3 text-muted-foreground">
              <AlertCircle className="h-8 w-8 text-destructive/60" />
              <p className="text-sm font-medium">Failed to load PDF</p>
              <p className="text-xs">The file &ldquo;{pdfSource}&rdquo; could not be loaded.</p>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
