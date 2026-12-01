# Texta – AI Document Intelligence System
### Multilingual, Citation-Grounded Document Retrieval with Voice & Text Querying

<p align="center">
  <strong>Making knowledge inside documents searchable, understandable, and accessible across languages.</strong>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Python-Backend-3776AB?logo=python" />
  <img src="https://img.shields.io/badge/FastAPI-API-009688?logo=fastapi" />
  <img src="https://img.shields.io/badge/React-Frontend-61DAFB?logo=react" />
  <img src="https://img.shields.io/badge/TailwindCSS-Styling-06B6D4?logo=tailwindcss" />
  <img src="https://img.shields.io/badge/ChromaDB-Vector%20Database-orange" />
  <img src="https://img.shields.io/badge/SentenceTransformers-Embeddings-blueviolet" />
</p>

---

## Overview

**Texta** is a multilingual AI-powered document intelligence system that enables users to search, retrieve, and understand information from multiple PDF documents using natural language queries.

The platform combines semantic search, multilingual sentence embeddings, vector-based retrieval, hybrid reranking, and citation-grounded responses to make document exploration more efficient.

Unlike traditional keyword-based document search, Texta understands the semantic meaning of queries and retrieves relevant information even when the wording differs from the original document.

Users can upload multiple PDFs, ask questions through text or voice, control document search scope, and receive relevant answers with explicit document references, page numbers, paragraph identifiers, and clickable PDF links.

The system is designed to make information retrieval across large and multilingual document collections more accessible, contextual, and traceable.

## The Problem

Searching through large collections of PDF documents manually can be time-consuming and inefficient.

Traditional document search systems also face several limitations:

- **Keyword Dependency:** Exact keyword matching often fails when queries use different wording from the source document.
- **Document Fragmentation:** Relevant information may be distributed across multiple PDFs.
- **Language Barriers:** Users may need to query documents written in different languages.
- **Lack of Traceability:** Answers without proper source references are difficult to verify.
- **Slow Processing:** Indexing large document collections synchronously can affect application responsiveness.
- **Limited Interaction:** Conventional document search interfaces often lack natural-language and voice-based querying.

Texta addresses these challenges through multilingual semantic retrieval and citation-aware document intelligence.

## Key Features

### 1. Multilingual Semantic Search
- Supports multilingual natural-language queries.
- Uses Sentence Transformers for semantic embeddings.
- Understands contextual similarity beyond exact keyword matches.
- Supports queries and documents in different languages.

### 2. Multi-PDF Document Intelligence
- Upload individual PDFs or multiple documents.
- Build a persistent vector index using ChromaDB.
- Search across all indexed documents.
- Restrict retrieval to selected documents.

### 3. Citation-Grounded Retrieval
- Retrieves relevant document passages.
- Tracks page numbers and paragraph identifiers.
- Returns document names and explicit references.
- Provides clickable PDF links for source verification.

### 4. Hybrid Search Reranking
Combines multiple retrieval signals:

- Semantic similarity.
- Keyword overlap.
- Language-based relevance boosting.

This improves the ranking of retrieved passages by considering more than embedding similarity alone.

### 5. Voice-Based Querying
- Supports voice input through the browser's Web Speech API.
- Converts spoken queries into text.
- Enables natural-language document search without manual typing.

### 6. Confidence-Aware Retrieval
- Provides configurable confidence thresholds.
- Filters low-confidence retrieval results.
- Supports a fallback message when relevant information cannot be retrieved with sufficient confidence.

### 7. Multilingual Answer Processing
- Detects the language of incoming queries.
- Tracks query and answer languages.
- Supports optional English translation of answers.
- Provides language-aware document retrieval.

### 8. Asynchronous PDF Indexing
- Processes uploaded PDF files through background indexing jobs.
- Tracks indexing progress through job identifiers.
- Supports status polling.
- Prevents long-running indexing operations from blocking the main API workflow.

### 9. Interactive Search Dashboard
- Folder and multi-file PDF upload.
- Text and voice query input.
- Multi-document search controls.
- Confidence threshold adjustment.
- Query history for follow-up questions.
- Ranked search results with citations.

---

## System Architecture

Texta follows a Retrieval-Augmented Generation (RAG)-inspired document retrieval architecture, with a focus on semantic search and source-grounded results.

```mermaid
flowchart TD
    A["PDF Documents"] --> B["FastAPI Backend"]
    B --> C["PDF Text Extraction"]
    C --> D["Page & Paragraph Tracking"]
    D --> E["Text Chunking"]
    E --> F["Multilingual Embeddings"]
    F --> G["ChromaDB Vector Index"]

    H["User Text / Voice Query"] --> I["Language Detection"]
    I --> J["Query Embedding"]

    J --> K["Semantic Retrieval"]
    G --> K

    K --> L["Hybrid Reranking"]
    L --> M["Confidence Threshold"]

    M --> N["Relevant Document Chunks"]
    N --> O["Citation & Reference Mapping"]
    O --> P["Answer Processing"]
    P --> Q["Optional English Translation"]
    Q --> R["React Dashboard"]

    S["Async Indexing Jobs"] --> C
```

## How It Works

### 1. Document Upload

Users upload individual PDF files or multiple documents through the React dashboard.

### 2. PDF Extraction

The FastAPI backend extracts document text while maintaining page and paragraph information.

### 3. Text Chunking

Extracted content is divided into smaller chunks while preserving document references and location metadata.

### 4. Multilingual Embedding Generation

The system uses:

`paraphrase-multilingual-mpnet-base-v2`

from Sentence Transformers to generate semantic vector representations of document chunks.

### 5. Vector Indexing

Generated embeddings and associated metadata are stored in a persistent ChromaDB vector index.

### 6. Query Processing

Users submit natural-language questions through text or voice input.

The backend detects the query language and generates its semantic embedding.

### 7. Semantic Retrieval & Hybrid Reranking

The system retrieves relevant document chunks and reranks them using:

- Semantic similarity.
- Keyword overlap.
- Language relevance.

### 8. Confidence Filtering

The configured minimum score determines whether retrieved results meet the required relevance threshold.

### 9. Citation Mapping

Relevant passages are mapped to their original document names, page numbers, paragraph IDs, and PDF links.

### 10. Answer Presentation

The frontend displays the processed answer, ranked cited results, and source references.

---

## Technology Stack

| Layer | Technologies |
|---|---|
| Programming | Python, JavaScript |
| Backend | FastAPI |
| Frontend | React |
| UI Styling | Tailwind CSS |
| Embeddings | Sentence Transformers |
| Embedding Model | paraphrase-multilingual-mpnet-base-v2 |
| Vector Database | ChromaDB |
| PDF Processing | PDF text extraction libraries |
| Language Detection | Language detection component |
| Voice Input | Web Speech API |
| Search | Semantic Search + Hybrid Reranking |
| API Communication | REST APIs |
| Development | Git, GitHub, VS Code |

## API Documentation

Texta exposes REST endpoints through FastAPI.

| Method | Endpoint | Description |
|---|---|---|
| GET | `/api/health` | Returns health status, indexed chunk count, embedding model and authentication status |
| GET | `/api/documents` | Lists indexed PDF documents |
| POST | `/api/index-pdfs` | Uploads PDFs and starts asynchronous indexing |
| GET | `/api/index-status/{job_id}` | Retrieves indexing progress and status |
| GET | `/api/files/{filename}` | Serves PDF files for citation links |
| POST | `/api/search` | Performs multilingual semantic document search |

### Search API Example

**Endpoint:**

`POST /api/search`

**Request Body:**

```json
{
  "query": "What does the contract say about termination?",
  "top_k": 6,
  "document_names": [
    "contract.pdf",
    "policy.pdf"
  ],
  "min_score": 0.34,
  "translate_to_english": true
}
```

**Parameters:**

| Parameter | Description |
|---|---|
| query | Natural-language search question |
| top_k | Maximum number of retrieved results |
| document_names | Selected PDFs to search |
| min_score | Minimum retrieval confidence threshold |
| translate_to_english | Enables optional English translation |

Use `document_names: null` to search across all indexed PDFs.

### Optional API Authentication

API key protection can be enabled using the `API_KEY` environment variable.

Include the following HTTP header in protected requests:

```http
X-API-Key: YOUR_API_KEY
```

---

## Project Structure

```text
AI-Document-Search/
│
├── backend/
│   ├── main.py
│   ├── requirements.txt
│   ├── PDF extraction
│   ├── language detection
│   ├── embedding generation
│   ├── ChromaDB indexing
│   ├── async indexing jobs
│   └── semantic search
│
├── frontend/
│   ├── src/
│   ├── components/
│   ├── pages/
│   ├── package.json
│   └── Tailwind configuration
│
└── README.md
```

*The directory names above illustrate the logical components; retain the actual filenames and folders from your repository when documenting the final structure.*

## Installation & Setup

### Prerequisites

- Python 3.10+
- Node.js and npm
- Git

### 1. Clone the Repository

```bash
git clone YOUR_REPOSITORY_URL

cd AI-Document-Search
```

### 2. Set Up the Backend

Create and activate a virtual environment:

```bash
python -m venv venv
```

Windows PowerShell:

```powershell
.\venv\Scripts\Activate.ps1
```

Install dependencies:

```bash
pip install -r backend/requirements.txt
```

### 3. Start the FastAPI Server

From the project root:

```bash
python -m uvicorn backend.main:app --reload --host 0.0.0.0 --port 8000
```

Backend API:

`http://localhost:8000`

Interactive API documentation:

`http://localhost:8000/docs`

### 4. Set Up the Frontend

Open another terminal:

```bash
cd frontend
```

Install dependencies:

```bash
npm install
```

Start the development server:

```bash
npm run dev
```

Open the Vite URL, usually:

`http://localhost:5173`

---

## Example Use Cases

| Use Case | Application |
|---|---|
| Academic Research | Search across multiple research papers |
| Legal Document Analysis | Retrieve contract clauses and relevant references |
| Business Documentation | Search policies, reports and internal PDFs |
| Multilingual Knowledge Retrieval | Ask questions across documents in different languages |
| Enterprise Knowledge Search | Explore information distributed across document collections |
| Educational Resources | Retrieve information from books, notes and study materials |

## Future Enhancements

- Integration of additional document formats such as DOCX and PPTX.
- Improved contextual reranking and retrieval evaluation.
- Conversation-aware multi-turn document questioning.
- Advanced table and image extraction from PDFs.
- Improved multilingual answer generation.
- User authentication and role-based document access.
- Document-level access control and multi-user indexing.
- Cloud deployment and scalable background processing.
- Advanced citation verification and retrieval monitoring.

## Project Highlights

Texta brings together several important AI engineering concepts:

- Multilingual Natural Language Processing.
- Semantic Embedding and Vector Search.
- Retrieval-Augmented Document Intelligence.
- Hybrid Information Retrieval.
- Asynchronous Backend Processing.
- Citation-Aware Information Retrieval.
- Voice-Based Human–Computer Interaction.
- Full-Stack AI Application Development.

The goal is to make large collections of documents easier to search, navigate, and understand without losing the connection to their original sources.

---

## Author

**Pratiksha Dharne**

B.Tech – Artificial Intelligence & Data Science  
Vishwakarma Institute of Technology, Pune

- GitHub: [@PratikshaDharne](https://github.com/PratikshaDharne)
- Portfolio: [Visit Portfolio](https://pratiksha-portfolio-e3i9ezzjr-pratikshadharne26-3388s-projects.vercel.app/)

---

<p align="center">
  <strong>Texta – Turning Documents into Searchable Knowledge.</strong>
</p>
