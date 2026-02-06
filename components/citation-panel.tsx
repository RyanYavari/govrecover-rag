'use client';

import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from '@/components/ui/sheet';
import { Badge } from '@/components/ui/badge';
import { ScrollArea } from '@/components/ui/scroll-area';
import { FileText, MapPin, BookOpen } from 'lucide-react';
import type { Citation } from '@/lib/types';

// ---------------------------------------------------------------------------
// Props
// ---------------------------------------------------------------------------

interface CitationPanelProps {
  open: boolean;
  onClose: () => void;
  citation: Citation | null;
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export default function CitationPanel({
  open,
  onClose,
  citation,
}: CitationPanelProps) {
  return (
    <Sheet open={open} onOpenChange={(isOpen) => !isOpen && onClose()}>
      <SheetContent className="w-full sm:max-w-lg p-0 flex flex-col">
        <SheetHeader className="px-6 pt-6 pb-4 border-b border-border">
          <SheetTitle className="flex items-center gap-2 text-primary">
            <FileText className="h-5 w-5" />
            Source Document
          </SheetTitle>
          <SheetDescription>
            Retrieved from the state compliance manual
          </SheetDescription>
        </SheetHeader>

        {citation ? (
          <div className="flex flex-col flex-1 overflow-hidden">
            {/* ---- Metadata header ---- */}
            <div className="px-6 py-4 bg-muted/50 border-b border-border space-y-3">
              {/* Source filename */}
              <div className="flex items-center gap-2 text-sm">
                <BookOpen className="h-4 w-4 text-muted-foreground" />
                <span className="font-medium">{citation.source}</span>
              </div>

              {/* Badges row */}
              <div className="flex flex-wrap gap-2">
                {citation.state && (
                  <Badge variant="outline" className="gap-1">
                    <MapPin className="h-3 w-3" />
                    {citation.state}
                  </Badge>
                )}
                {citation.page !== null && (
                  <Badge variant="outline">Page {citation.page}</Badge>
                )}
                {citation.section && (
                  <Badge variant="secondary">{citation.section}</Badge>
                )}
              </div>
            </div>

            {/* ---- Source text content ---- */}
            <ScrollArea className="flex-1 px-6 py-4">
              <div className="prose prose-sm max-w-none text-foreground">
                <pre className="whitespace-pre-wrap font-[family-name:var(--font-geist-sans)] text-sm leading-relaxed bg-transparent p-0 m-0 border-none">
                  {citation.content}
                </pre>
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
  );
}
