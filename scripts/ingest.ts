/**
 * GovCite Ingestion Pipeline
 *
 * This script implements the "Write Path" from ARCHITECTURE.md:
 * 1. Parse PDFs using LlamaParse API (preserves markdown structure)
 * 2. Chunk content using MarkdownNodeParser (respects headers)
 * 3. Generate dense embeddings (OpenAI text-embedding-3-small)
 * 4. Upsert to Supabase with metadata for hybrid search
 *
 * Usage: npm run ingest
 */

import { config } from 'dotenv';
import { LlamaCloud } from '@llamaindex/llama-cloud';
import { Document as LlamaDocument, MarkdownNodeParser } from 'llamaindex';
import { OpenAIEmbedding } from '@llamaindex/openai';
import { createClient } from '@supabase/supabase-js';
import * as fs from 'fs';
import * as path from 'path';

// Load environment variables from .env.local
config({ path: path.join(process.cwd(), '.env.local') });

// ============================================================================
// Configuration
// ============================================================================

const DATA_DIR = path.join(process.cwd(), 'data');
const BATCH_SIZE = 10;
const EMBEDDING_DIMENSIONS = 1536;
const PARSE_TIMEOUT_SECONDS = 300;
const POLL_INTERVAL_SECONDS = 2;
const PROGRESS_LOG_INTERVAL = 10;

// Validate environment variables
if (!process.env.LLAMA_CLOUD_API_KEY) {
  throw new Error('LLAMA_CLOUD_API_KEY is required for LlamaParse');
}

if (!process.env.OPENAI_API_KEY) {
  throw new Error('OPENAI_API_KEY is required for embeddings');
}

if (!process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) {
  throw new Error('SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required');
}

// Initialize Supabase client
const supabase = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY,
  {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  }
);

// ============================================================================
// Initialize Services
// ============================================================================

// LlamaParse API client (LlamaCloud SDK)
const llamaParseClient = new LlamaCloud({
  apiKey: process.env.LLAMA_CLOUD_API_KEY,
});

// Markdown parser that respects header boundaries
const markdownParser = new MarkdownNodeParser();

// OpenAI embedding model
const embedModel = new OpenAIEmbedding({
  apiKey: process.env.OPENAI_API_KEY,
  model: 'text-embedding-3-small',
  dimensions: EMBEDDING_DIMENSIONS,
});

// ============================================================================
// Helper Functions
// ============================================================================

/**
 * Get all PDF files from the data directory
 */
function getPDFFiles(): string[] {
  if (!fs.existsSync(DATA_DIR)) {
    console.error(`❌ Data directory not found: ${DATA_DIR}`);
    console.log('💡 Create a ./data directory and add your PDF files');
    process.exit(1);
  }

  const files = fs.readdirSync(DATA_DIR)
    .filter(file => file.toLowerCase().endsWith('.pdf'))
    .map(file => path.join(DATA_DIR, file));

  if (files.length === 0) {
    console.error('❌ No PDF files found in ./data directory');
    process.exit(1);
  }

  return files;
}

/**
 * Extract state code from filename
 * Example: "FL_Claimant_Guide.pdf" -> "FL"
 */
function extractStateFromFilename(filename: string): string {
  const basename = path.basename(filename, '.pdf');
  const match = basename.match(/^([A-Z]{2})/);
  return match ? match[1] : 'UNKNOWN';
}

// Page marker used to track page boundaries through the chunking pipeline
const PAGE_MARKER_PREFIX = '<!-- PAGE:';
const PAGE_MARKER_REGEX = /<!-- PAGE:(\d+) -->/g;

/**
 * Parse PDF using LlamaParse API.
 * Returns markdown with embedded page markers (<!-- PAGE:N -->) so that
 * downstream chunking can determine which page each chunk came from.
 */
async function parsePDFWithLlamaParse(filePath: string): Promise<string> {
  try {
    console.log('   ⏳ Uploading and processing with LlamaParse...');

    // Read file as buffer
    const fileBuffer = fs.readFileSync(filePath);
    const file = new File([fileBuffer], path.basename(filePath), { type: 'application/pdf' });

    // Use parse() convenience method: creates job, polls until complete, returns result
    const result = await llamaParseClient.parsing.parse({
      tier: 'cost_effective',     // Good balance of speed and accuracy
      version: 'latest',
      upload_file: file,
      expand: ['markdown'],       // Request markdown content in response
    }, {
      verbose: false,
      timeout: PARSE_TIMEOUT_SECONDS,
      pollingInterval: POLL_INTERVAL_SECONDS,
    });

    // Prefer per-page output so we can embed page markers
    const pages = result.markdown?.pages
      ?.filter((p): p is { markdown: string; page_number: number; success: true } =>
        'success' in p && p.success === true
      );

    let markdownContent: string;

    if (pages && pages.length > 0) {
      // Embed page markers into the combined markdown
      markdownContent = pages
        .map(p => `${PAGE_MARKER_PREFIX}${p.page_number} -->\n${p.markdown}`)
        .join('\n\n');
      console.log(`   ✓ Parsed ${pages.length} pages with page markers`);
    } else if (result.markdown_full) {
      // Fallback: single string, no page info available
      markdownContent = result.markdown_full;
      console.log('   ⚠ Using markdown_full (no per-page data, pages will be null)');
    } else {
      throw new Error('No markdown content returned from LlamaParse');
    }

    console.log('   ✓ Successfully parsed with LlamaParse');
    return markdownContent;
  } catch (error) {
    console.error('   ❌ LlamaParse error:', error);
    throw error;
  }
}

/**
 * Extract the page number from a chunk's text content by finding the last
 * page marker (<!-- PAGE:N -->) that appears in or before the chunk.
 */
function extractPageFromContent(content: string): number | null {
  let lastPage: number | null = null;
  let match: RegExpExecArray | null;
  const regex = new RegExp(PAGE_MARKER_REGEX.source, 'g');
  while ((match = regex.exec(content)) !== null) {
    lastPage = parseInt(match[1], 10);
  }
  return lastPage;
}

/**
 * Strip page marker comments from chunk text so they don't appear
 * in the stored content or get sent to the LLM.
 */
function stripPageMarkers(content: string): string {
  return content.replace(/<!-- PAGE:\d+ -->\n?/g, '').trim();
}

/**
 * Generate embedding for a text chunk
 */
async function generateEmbedding(text: string): Promise<number[]> {
  try {
    const embedding = await embedModel.getTextEmbedding(text);
    return embedding;
  } catch (error) {
    console.error('❌ Error generating embedding:', error);
    throw error;
  }
}

/**
 * Upsert documents to Supabase in batches
 */
interface ChunkRecord {
  content: string;
  metadata: {
    state: string;
    type: string;
    source: string;
    page: number | null;
    section: string | null;
    parent_section: string | null;
  };
  embedding: number[];
}

async function upsertToSupabase(chunks: ChunkRecord[]): Promise<void> {
  const records = chunks.map(chunk => ({
    content: chunk.content,
    metadata: chunk.metadata,
    embedding: chunk.embedding,
  }));

  const { data, error } = await supabase
    .from('documents')
    .insert(records)
    .select('id');

  if (error) {
    throw new Error(`Supabase upsert failed: ${error.message}`);
  }

  console.log(`✅ Upserted ${data?.length || 0} chunks to Supabase`);
}

/**
 * Process a single PDF file through the ingestion pipeline
 */
async function processPDF(filePath: string): Promise<number> {
  const filename = path.basename(filePath);
  const state = extractStateFromFilename(filename);

  console.log(`\n📄 Processing: ${filename}`);
  console.log(`   State: ${state}`);

  try {
    // Step 1: Parse PDF using LlamaParse
    const markdownContent = await parsePDFWithLlamaParse(filePath);

    // Create a LlamaIndex document
    const document = new LlamaDocument({
      text: markdownContent,
      metadata: {
        source: filename,
        state,
      },
    });

    // Step 2: Chunk documents using MarkdownNodeParser
    console.log('   ⏳ Chunking with MarkdownNodeParser...');
    const chunks = markdownParser.getNodesFromDocuments([document]);
    console.log(`   ✓ Created ${chunks.length} chunks`);

    // Step 3: Generate embeddings and prepare for upsert
    console.log('   ⏳ Generating embeddings...');
    const chunksWithEmbeddings: ChunkRecord[] = [];

    for (let i = 0; i < chunks.length; i++) {
      const chunk = chunks[i];
      const rawContent = chunk.getText();

      // Extract page number from embedded markers before stripping them
      const page = extractPageFromContent(rawContent);
      const content = stripPageMarkers(rawContent);

      // Skip empty chunks
      if (!content || content.trim().length === 0) {
        continue;
      }

      // Generate embedding (uses clean content without page markers)
      const embedding = await generateEmbedding(content);

      // Prepare metadata
      const metadata = {
        state,
        type: 'guide',
        source: filename,
        page,
        section: chunk.metadata?.section || null,
        parent_section: chunk.metadata?.parent_section || null,
      };

      chunksWithEmbeddings.push({
        content,
        metadata,
        embedding,
      });

      // Progress indicator
      if ((i + 1) % PROGRESS_LOG_INTERVAL === 0) {
        console.log(`   ⏳ Generated ${i + 1}/${chunks.length} embeddings...`);
      }
    }

    console.log(`   ✓ Generated ${chunksWithEmbeddings.length} embeddings`);

    // Step 4: Upsert to Supabase in batches
    console.log('   ⏳ Upserting to Supabase...');
    for (let i = 0; i < chunksWithEmbeddings.length; i += BATCH_SIZE) {
      const batch = chunksWithEmbeddings.slice(i, i + BATCH_SIZE);
      await upsertToSupabase(batch);

      // Progress indicator
      console.log(`   ⏳ Progress: ${Math.min(i + BATCH_SIZE, chunksWithEmbeddings.length)}/${chunksWithEmbeddings.length}`);
    }

    console.log(`✅ Successfully processed ${filename}`);
    return chunksWithEmbeddings.length;

  } catch (error) {
    console.error(`❌ Failed to process ${filename}:`, error);
    throw error;
  }
}

// ============================================================================
// Main Execution
// ============================================================================

async function main() {
  console.log('🚀 GovCite Ingestion Pipeline Starting...\n');
  console.log('================================================');
  console.log('Configuration:');
  console.log(`  Data Directory: ${DATA_DIR}`);
  console.log(`  Batch Size: ${BATCH_SIZE} documents`);
  console.log('================================================\n');

  // Get all PDF files
  const pdfFiles = getPDFFiles();
  console.log(`📚 Found ${pdfFiles.length} PDF file(s):\n`);
  pdfFiles.forEach((file, idx) => {
    console.log(`   ${idx + 1}. ${path.basename(file)}`);
  });

  // Process each PDF
  let totalChunks = 0;
  const startTime = Date.now();

  for (const pdfFile of pdfFiles) {
    try {
      const chunkCount = await processPDF(pdfFile);
      totalChunks += chunkCount;
    } catch (error) {
      console.error(`\n⚠️  Skipping ${path.basename(pdfFile)} due to error\n`);
      // Continue with next file instead of crashing
    }
  }

  // Summary
  const duration = ((Date.now() - startTime) / 1000).toFixed(2);
  console.log('\n================================================');
  console.log('✨ Ingestion Complete!');
  console.log('================================================');
  console.log(`📊 Summary:`);
  console.log(`   Files Processed: ${pdfFiles.length}`);
  console.log(`   Total Chunks: ${totalChunks}`);
  console.log(`   Duration: ${duration}s`);
  console.log('================================================\n');

  console.log('💡 Next Steps:');
  console.log('   1. Verify data in Supabase Dashboard');
  console.log('   2. Run a test query: SELECT COUNT(*) FROM documents;');
  console.log('   3. Proceed to Phase 2: RAG Backend\n');
}

// Run the pipeline
main()
  .then(() => {
    console.log('✅ Script completed successfully');
    process.exit(0);
  })
  .catch((error) => {
    console.error('\n❌ Script failed:', error);
    process.exit(1);
  });
