# Architecture and data flow

Portfolio AI builds a private search index from approved public sources. A shared Node.js engine serves the Next.js React panel, the Hosted widget and the Vite local preview. The engine takes a corpus, a question and configuration. Each integration supplies its own HTTP access controls and UI.

## Repository layout

| To work on | Start here |
| --- | --- |
| Hosted HTTP requests, corpus loading, or question logs | [Next.js route](../app/) and [Hosted server modules](../lib/hosted/). The route delegates to the handler, which loads the runtime and records question events. |
| Chat UI or embed | [Chat components](../components/portfolio-chat/) contains the native React panel and the Hosted widget's HTML, CSS, JavaScript, and icons. |
| Knowledge capture, retrieval, or answers | [Knowledge code](../lib/knowledge/) and [chat engine](../lib/portfolio-chat/). [Publishing scripts](../scripts/portfolio-knowledge/) handle discovery, local preview, and corpus builds. |
| Local chat tooling, installation checks, or manual evaluation | [Scripts](../scripts/) contains the command entry points. [Tests](../tests/) contains chat, knowledge, and PostgreSQL specs and the fixture hosts and mocks. |
| Database setup or cleanup | [Supabase](../supabase/) contains ordered migrations and the optional retention query. |
| Native integration and rebuild hooks | [Examples](../examples/) contains the Atlas host and the optional portfolio refresh workflow. |

```mermaid
flowchart LR
  A[Approved URLs and source files] --> B[Extract, verify and chunk]
  B --> C[Private corpus and passage vectors]
  U[Question and optional page or conversation] --> Q[Resolve project and topic]
  C --> H[Orama BM25 and optional vector search]
  Q --> H
  H --> E[Fuse ranks and assemble evidence]
  E --> R[Clarify, decline or return cited excerpts]
  E --> M[Check model limits and generate once]
  M --> V[Validate claims and resolve citations]
```

## 1. Publish knowledge

Hosted discovers same-origin sources at build time using sitemaps and internal links. An exact URL list is available for Hosted and Vite preview. A manifest can combine rendered pages, Markdown, static MDX and JSON. An entry declares its public URL, language, page kind and, when applicable, a project ID and heading anchors. The publisher verifies anonymously that the declared text and anchors are visible at the same-origin URL. It excludes protected paths and their descendants, hidden content and indexing exclusions. File adapters read from the integration root. Static MDX accepts plain content with headings. Dynamic content can use the rendered adapter when it is available in the anonymous capture.

Versioned chunks keep their project, language, section and canonical URL. With Enhanced Search (Hybrid Search), the publisher encodes passage text in batches and writes base64-encoded Float32 vectors alongside the corpus in the same private artifact. The vector index records its version, model ID, dimensions and content hash. Next.js also binds the corpus to its Next build ID. Keep the artifact out of public directories and Git.

Hosted reads `.portfolio-knowledge/hosted.json` from the deployed server bundle. Next.js reads `.portfolio-knowledge/corpus.json`, and the local widget reads `.portfolio-knowledge/local-preview.json`. The discovery report lists candidate pages and exclusions. The snapshot contains the approved passages, their source links, and any passage vectors used for answering questions.

Hosted publishes a fresh snapshot on each assistant build. A publishing hook can trigger that build after the portfolio reports a successful production deployment. Each automatic refresh repeats discovery using the configured exclusions. With curated sources, it reads the configured path list or manifest. A failed build leaves the last successful deployment serving. Native Next.js refreshes alongside the host build. Vite preview needs an explicit capture and restart.

## 2. Retrieve and assemble evidence

The engine validates the current page and selected text against the approved corpus. It resolves project names, aliases and references using the latest question and, when available, earlier turns. A verified current project can resolve a bare reference. An unresolved reference returns a clarification. Explicit project names take priority over older context. Topic detection guides evidence selection and leaves a general search path for open-ended questions.

Orama supplies full-text BM25 scores. The configured embedding provider encodes the question and cosine similarity finds passages with related meaning. A corpus and model match reuses the published passage vectors. Older or incompatible indexes can be regenerated in memory once per corpus and provider per running instance. The runtime can fall back to a unique literal match if the configured encoder fails to load.

The retriever uses weighted Reciprocal Rank Fusion to order qualified keyword and vector candidates. Exact public phrases receive priority. Qualification uses model-specific similarity thresholds and lexical support. The evidence stage keeps current public chunks, removes duplicate passages, respects explicit project scope and caps context size. A comparison needs relevant evidence for each project. A similar passage can be insufficient to answer a specific question about a cost, person, research topic or outcome. [Reciprocal Rank Fusion paper](https://cormack.uwaterloo.ca/cormacksigir09-rrf.pdf)

### Retrieval modes

| Setting | Runtime behavior |
| --- | --- |
| Standard Search (Keyword Search) · `PORTFOLIO_RETRIEVAL_MODE=keyword` (Hosted default) | Local BM25 and lexical checks. The build and runtime skip embedding downloads and inference. Next.js file tracing excludes cached models and native embedding dependencies. |
| Enhanced Search (Hybrid Search) · `PORTFOLIO_RETRIEVAL_MODE=hybrid` (Native and local preview default) | BM25 and a pinned quantized multilingual MiniLM encoder. |

Hosts extending the engine can provide an `EmbeddingProvider` through the Next.js publisher configuration and the server's `PortfolioChatConfig`. Use the same provider at publication and serving time. Its cache identity must change when the model, preprocessing or vector format changes. The interface takes query or passage text and returns finite unit-normalized vectors with fixed dimensions. It includes qualification thresholds because cosine score distributions vary by model. The shared retriever is the extension point for future candidate reranking. The shipped modes use in-process ranking and storage.

## 3. Answer and validate

Excerpt and generated replies use the same retrieval engine. Hosted uses Standard Search (Keyword Search) by default and returns Content-based Answers with server-owned source links. For supported requests, the app checks its process-local model limits and any shared quota before making one provider call. A clarification, unsafe request or insufficient evidence returns before these checks. The generator receives approved passages, evidence identifiers and limited question context. The prompt treats these inputs as untrusted data and asks for structured claims, evidence keys and short follow-up suggestions.

The server accepts evidence keys only from the current pack and rebuilds citation links from approved sources. It checks project scope, numbers, negation and personal contribution when supported by the available evidence. The server verifies selected text against one chunk or adjacent chunks in the same approved source section. A verified selection with insufficient evidence returns a decline. When Hosted reaches a model limit or the provider fails, it can reuse that same pack for cited excerpts. The native Next.js endpoint retains its explicit HTTP errors for configured-model quota and provider failures.

## 4. Integrate and operate

Use the existing Hosted script with a public site on a framework that can load the script and frame, or the Next.js Registry item for an in-app React panel and typed API routes. The Vite preview runs on loopback and uses the same widget assets and core. The widget keeps the transcript in browser memory and sends the current question, available page or selection context, and up to five completed turns within the request size limit. A suggested follow-up carries a passage ID for a related section. The server verifies the ID and returns the cited excerpt without a model call. The native panel keeps recent turns in browser memory and sends only as many complete turns as fit the request limit.

Excerpt mode needs no model key or database. Hosted and native generation have built-in per-process limits and can use a shared Supabase quota. Hosted can also opt into a Vercel Firewall SDK quota. Qwen is the default generation provider when enabled. OpenAI and AI Gateway are alternatives with host configuration and applicable access policies. [Integration](integration.md) · [Security and deployment](security.md)

The Vercel install command skips ONNX’s optional CUDA download and Puppeteer’s separate browser download. Hosted capture uses the Chromium binary provided for Linux builds. Enhanced Search bundles include the pinned model and retain one lazy CPU session per instance. Inference uses at most two CPU threads, capped by the parallelism reported by Node.js. Builds and requests each consume the applicable hosting allowances. Vercel meters Function memory by provisioned capacity and time. [Vercel Function limits](https://vercel.com/docs/functions/limitations) · [Fluid compute usage](https://vercel.com/docs/functions/usage-and-pricing)

`PORTFOLIO_AI_TIMING=1` emits timings for knowledge, retrieval, evidence assembly and generation, plus provider token counts when available. Hosted includes the request status, answer mode, and a fallback reason when applicable. These diagnostic logs omit question, evidence, and answer text. Hosted question logging is off by default and can be enabled to write the current question and reply to the deployment owner's Supabase project. Next.js can opt into metadata events with `PORTFOLIO_AI_ANALYTICS=1`. Provider requests include the current question and bounded evidence. Recent turns sent by the Next.js panel also count toward model input usage when generation is enabled. [Question logging setup](security.md#optional-hosted-question-logging)

## Compatibility and limits

- Published builds reuse passage vectors. Older schema-v1 corpora are accepted if their published content is valid. Publish again when changing the source list or model for predictable startup and latency.
- Ingested locales are English, Chinese and Japanese. Standard Search cannot reliably match paraphrases or a query in another language. Enhanced Search recall still depends on the encoder, corpus quality and evidence rules.
- Source citations and heuristic consistency checks improve traceability. They cannot guarantee factual entailment or catch every unsupported claim and injection attempt.
- Reader URLs must satisfy the source contract and render their content using allowed resources. The in-memory search index is designed for small site corpora. Hosted excerpt limits are per process, and local inference uses host CPU and memory.

Run the [release checks](evaluation.md) or the [synthetic evaluations](../scripts/evaluation/) when changing retrieval or grounding.
