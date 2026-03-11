# AI Document Search System

Multilingual, citation-grounded AI document retrieval with voice and text querying.

## Project Structure

- `backend/` FastAPI API for PDF extraction, language detection, ChromaDB indexing, async indexing jobs, and semantic search.
- `frontend/` React + Tailwind dashboard for folder upload, text/voice search, multi-document scope control, confidence threshold, and translated answer view.

## Backend (FastAPI)

1. Create a virtual environment and activate it.
2. Install dependencies:
   ```bash
   pip install -r backend/requirements.txt
   ```
3. Start server:
   ```bash
   python -m uvicorn backend.main:app --reload --host 0.0.0.0 --port 8000
   ```

### Backend API

- `GET /api/health` health + indexed chunk count + embedding model + auth status
- `GET /api/documents` list indexed PDF names
- `POST /api/index-pdfs` starts async indexing job from multipart upload (`files`)
- `GET /api/index-status/{job_id}` polling endpoint for indexing status/progress
- `GET /api/files/{filename}` static PDF serving endpoint (used for citation links)
- `POST /api/search` semantic search body:
  ```json
  {
    "query": "What does the contract say about termination?",
    "top_k": 6,
    "document_names": ["contract.pdf", "policy.pdf"],
    "min_score": 0.34,
    "translate_to_english": true
  }
  ```
  Use `document_names: null` to search across all indexed PDFs.

### Optional Auth

- Set `API_KEY` environment variable to enable API key protection.
- Send key in header `X-API-Key`.

## Frontend (React + Tailwind)

1. Install dependencies:
   ```bash
   cd frontend
   npm install
   ```
2. Run dev server:
   ```bash
   npm run dev
   ```
3. Open the URL shown by Vite (default `http://localhost:5173`).

## Features Implemented

- Upload a folder (or multiple files) of PDFs
- Async indexing with job status polling
- PDF text extraction with page + paragraph + chunk tracking
- Multilingual SentenceTransformer embeddings (`paraphrase-multilingual-mpnet-base-v2`)
- ChromaDB persistent vector index
- Hybrid reranking (semantic + keyword overlap + language boost)
- Search scoped to one, many, or all selected PDFs
- Confidence threshold with low-confidence fallback message
- Language detection (`query_language`, `answer_language`)
- Optional English translation of answer
- Semantic search API returning document name + page number + paragraph ID + explicit reference + PDF link
- React dashboard with modern Tailwind styling
- Voice query input via Web Speech API
- Query history chips for asking multiple follow-up questions quickly
- Answer block with citations plus ranked cited results
