'use client';

import { useChat } from '@ai-sdk/react';
import { DefaultChatTransport } from 'ai';
import { useState, useRef, useEffect, FormEvent, type ReactNode } from 'react';
import { Send, Loader2, Scale, AlertCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { ScrollArea } from '@/components/ui/scroll-area';
import { cn } from '@/lib/utils';
import type { Citation } from '@/lib/types';

// ---------------------------------------------------------------------------
// Props
// ---------------------------------------------------------------------------

interface ChatInterfaceProps {
  onCitationClick: (citation: Citation) => void;
  onSourcesReceived: (sources: Citation[]) => void;
}

// ---------------------------------------------------------------------------
// Citation Regex — matches [Source: filename, Page X]
// ---------------------------------------------------------------------------

const CITATION_REGEX = /\[Source:\s*(.+?),\s*Page\s*(.+?)\]/g;

/**
 * Parses raw AI text and replaces citation markers with clickable badges.
 * Returns an array of ReactNode (text strings + Badge elements).
 */
function renderTextWithCitations(
  text: string,
  sources: Citation[],
  onCitationClick: (citation: Citation) => void,
): ReactNode[] {
  const parts: ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  const regex = new RegExp(CITATION_REGEX.source, 'g');

  while ((match = regex.exec(text)) !== null) {
    // Text before this citation
    if (match.index > lastIndex) {
      parts.push(text.slice(lastIndex, match.index));
    }

    const sourceName = match[1].trim();
    const pageStr = match[2].trim();

    // Find matching source chunk
    const matched = sources.find(
      (s) =>
        s.source === sourceName &&
        String(s.page) === pageStr,
    );

    parts.push(
      <Badge
        key={`cite-${match.index}`}
        variant="secondary"
        className="cursor-pointer mx-0.5 inline-flex items-center gap-1 bg-primary/10 text-primary hover:bg-primary/20 transition-colors"
        onClick={() => {
          if (matched) {
            onCitationClick(matched);
          } else {
            // Fallback: create a minimal citation object
            onCitationClick({
              content: `Source: ${sourceName}, Page ${pageStr}`,
              source: sourceName,
              page: parseInt(pageStr) || null,
              state: '',
              section: '',
              rank: 0,
              relevanceScore: 0,
            });
          }
        }}
      >
        <Scale className="h-3 w-3" />
        {sourceName} p.{pageStr}
      </Badge>,
    );

    lastIndex = regex.lastIndex;
  }

  // Remaining text after last citation
  if (lastIndex < text.length) {
    parts.push(text.slice(lastIndex));
  }

  return parts;
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export default function ChatInterface({
  onCitationClick,
  onSourcesReceived,
}: ChatInterfaceProps) {
  const [input, setInput] = useState('');
  const [error, setError] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const latestSourcesRef = useRef<Citation[]>([]);

  const { messages, sendMessage, status } = useChat({
    transport: new DefaultChatTransport({ api: '/api/chat' }),
    onError: (err) => {
      setError(err.message || 'Something went wrong. Please try again.');
    },
  });

  const isLoading = status === 'streaming' || status === 'submitted';

  // Extract sources from the latest assistant message's data parts
  useEffect(() => {
    if (messages.length === 0) return;

    const lastAssistant = [...messages]
      .reverse()
      .find((m) => m.role === 'assistant');
    if (!lastAssistant) return;

    const sourcesPart = lastAssistant.parts.find(
      (p) => 'type' in p && p.type === 'data-sources',
    );

    if (sourcesPart && 'data' in sourcesPart) {
      const sources = sourcesPart.data as Citation[];
      if (sources && Array.isArray(sources) && sources.length > 0) {
        latestSourcesRef.current = sources;
        onSourcesReceived(sources);
      }
    }
  }, [messages, onSourcesReceived]);

  // Auto-scroll to bottom on new messages
  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages]);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = input.trim();
    if (!trimmed || isLoading) return;
    setError(null);
    sendMessage({ text: trimmed });
    setInput('');
  };

  return (
    <div className="flex flex-col h-full">
      {/* ---- Scrollable message list ---- */}
      <ScrollArea className="flex-1 px-4 py-6" ref={scrollRef}>
        {messages.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-full text-center py-20">
            <div className="rounded-full bg-primary/10 p-4 mb-4">
              <Scale className="h-8 w-8 text-primary" />
            </div>
            <h3 className="text-lg font-semibold text-foreground mb-1">
              Ask a Compliance Question
            </h3>
            <p className="text-sm text-muted-foreground max-w-md">
              Query state-specific unclaimed property regulations.
              Try: &ldquo;What are the due diligence requirements for reporting unclaimed property in Florida?&rdquo;
            </p>
          </div>
        ) : (
          <div className="space-y-4 max-w-3xl mx-auto">
            {messages.map((msg) => {
              const isUser = msg.role === 'user';

              // Collect text from parts
              const textContent = msg.parts
                .filter(
                  (p): p is { type: 'text'; text: string } =>
                    p.type === 'text',
                )
                .map((p) => p.text)
                .join('');

              if (!textContent && isUser) return null;

              return (
                <div
                  key={msg.id}
                  className={cn(
                    'flex',
                    isUser ? 'justify-end' : 'justify-start',
                  )}
                >
                  <div
                    className={cn(
                      'rounded-xl px-4 py-3 max-w-[85%] text-sm leading-relaxed',
                      isUser
                        ? 'bg-primary text-primary-foreground'
                        : 'bg-card border border-border shadow-sm text-foreground',
                    )}
                  >
                    {isUser ? (
                      textContent
                    ) : (
                      <div className="whitespace-pre-wrap">
                        {renderTextWithCitations(
                          textContent,
                          latestSourcesRef.current,
                          onCitationClick,
                        )}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}

            {/* Streaming indicator */}
            {isLoading && (
              <div className="flex justify-start">
                <div className="rounded-xl px-4 py-3 bg-card border border-border shadow-sm">
                  <Loader2 className="h-4 w-4 animate-spin text-primary" />
                </div>
              </div>
            )}

            {/* Error message */}
            {error && !isLoading && (
              <div className="flex justify-start">
                <div className="rounded-xl px-4 py-3 max-w-[85%] text-sm bg-destructive/10 border border-destructive/20 text-destructive flex items-start gap-2">
                  <AlertCircle className="h-4 w-4 mt-0.5 shrink-0" />
                  <div>
                    <p className="font-medium">Failed to get a response</p>
                    <p className="text-xs mt-1 opacity-80">{error}</p>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}
      </ScrollArea>

      {/* ---- Fixed bottom input bar ---- */}
      <div className="border-t border-border bg-background px-4 py-3">
        <form
          onSubmit={handleSubmit}
          className="flex items-center gap-2 max-w-3xl mx-auto"
        >
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Ask about state compliance..."
            disabled={isLoading}
            className="flex-1 rounded-lg border border-input bg-background px-4 py-2.5 text-sm placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring focus:border-transparent disabled:opacity-50"
          />
          <Button
            type="submit"
            size="icon"
            disabled={isLoading || !input.trim()}
            className="shrink-0"
          >
            {isLoading ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Send className="h-4 w-4" />
            )}
          </Button>
        </form>
      </div>
    </div>
  );
}
