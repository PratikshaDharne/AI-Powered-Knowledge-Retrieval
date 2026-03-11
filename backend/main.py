import os
import re
import uuid
from collections import Counter
from pathlib import Path
from threading import Lock, Thread
from typing import Any, Dict, List, Optional
from urllib.parse import quote

import chromadb
from chromadb.api.models.Collection import Collection
from fastapi import Depends, FastAPI, File, Header, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from langdetect import LangDetectException, detect
from pydantic import BaseModel, Field
from pypdf import PdfReader
from sentence_transformers import SentenceTransformer

try:
    from deep_translator import GoogleTranslator
except Exception:
    GoogleTranslator = None


BASE_DIR = Path(__file__).resolve().parent
STORAGE_DIR = BASE_DIR / "storage"
CHROMA_DIR = BASE_DIR / "chroma_data"
COLLECTION_NAME = "pdf_chunks"
EMBEDDING_MODEL_NAME = "paraphrase-multilingual-mpnet-base-v2"
CONFIDENCE_DEFAULT = float(os.getenv("MIN_CONFIDENCE", "0.34"))
API_KEY = os.getenv("API_KEY", "").strip()

STORAGE_DIR.mkdir(parents=True, exist_ok=True)
CHROMA_DIR.mkdir(parents=True, exist_ok=True)


def require_api_key(x_api_key: Optional[str] = Header(default=None)) -> None:
    if not API_KEY:
        return
    if x_api_key != API_KEY:
        raise HTTPException(status_code=401, detail="Invalid API key.")


def clean_inline_text(value: str) -> str:
    return re.sub(r"\s+", " ", value or "").strip()


def split_paragraphs(raw_text: str) -> List[str]:
    if not raw_text:
        return []

    blocks = re.split(r"\n\s*\n+", raw_text.strip())
    paragraphs: List[str] = []
    for block in blocks:
        cleaned = clean_inline_text(block)
        if len(cleaned) >= 25:
            paragraphs.append(cleaned)
    return paragraphs


def chunk_long_paragraph(text: str, chunk_size: int = 850, overlap: int = 140) -> List[str]:
    if len(text) <= chunk_size:
        return [text]

    chunks: List[str] = []
    start = 0
    while start < len(text):
        end = min(len(text), start + chunk_size)
        chunks.append(text[start:end])
        if end == len(text):
            break
        start = max(0, end - overlap)
    return chunks


def tokenize(text: str) -> List[str]:
    return re.findall(r"[a-z0-9]+", (text or "").lower())


def keyword_overlap_score(query_tokens: List[str], text_tokens: List[str]) -> float:
    if not query_tokens or not text_tokens:
        return 0.0
    q = Counter(query_tokens)
    t = Counter(text_tokens)
    overlap = sum(min(q[token], t[token]) for token in q.keys())
    return overlap / max(1, len(query_tokens))


def detect_language(text: str) -> str:
    sample = clean_inline_text(text)[:600]
    if len(sample) < 20:
        return "unknown"
    try:
        return detect(sample)
    except LangDetectException:
        return "unknown"


def maybe_translate_to_english(text: str) -> Optional[str]:
    if not text.strip():
        return None
    if GoogleTranslator is None:
        return None
    try:
        return GoogleTranslator(source="auto", target="en").translate(text)
    except Exception:
        return None


def to_int(value: Any, default: int) -> int:
    try:
        if value is None:
            return default
        return int(value)
    except (TypeError, ValueError):
        return default


def build_highlight_term(text: str, query: str) -> str:
    snippet_words = re.findall(r"[A-Za-z0-9]+", clean_inline_text(text).lower())
    query_words = [w for w in re.findall(r"[A-Za-z0-9]+", query.lower()) if len(w) >= 3]

    snippet_set = set(snippet_words)
    for word in query_words:
        if word in snippet_set:
            return word

    for word in snippet_words:
        if len(word) >= 4:
            return word
    return snippet_words[0] if snippet_words else ""


class SearchRequest(BaseModel):
    query: str = Field(min_length=2, max_length=500)
    top_k: int = Field(default=6, ge=1, le=20)
    document_name: Optional[str] = None
    document_names: Optional[List[str]] = None
    min_score: float = Field(default=CONFIDENCE_DEFAULT, ge=0.0, le=1.0)
    translate_to_english: bool = False


class SearchResult(BaseModel):
    document_name: str
    page_number: int
    paragraph_id: int
    chunk_id: int
    language: str
    score: float
    semantic_score: float
    keyword_score: float
    snippet: str
    reference: str
    pdf_url: str
    highlight_term: str


class SearchResponse(BaseModel):
    answer: str
    answer_language: str
    query_language: str
    translated_answer_en: Optional[str] = None
    low_confidence: bool = False
    message: Optional[str] = None
    results: List[SearchResult]


class IndexJob(BaseModel):
    job_id: str
    status: str
    message: str
    documents_indexed: List[str] = []
    chunks_indexed: int = 0
    progress: int = 0
    total: int = 0


class DocumentIndex:
    def __init__(self) -> None:
        self.model = SentenceTransformer(EMBEDDING_MODEL_NAME)
        self.client = chromadb.PersistentClient(path=str(CHROMA_DIR))
        self.lock = Lock()
        self.collection = self._get_or_create_collection()

    def _get_or_create_collection(self) -> Collection:
        return self.client.get_or_create_collection(
            name=COLLECTION_NAME,
            metadata={"hnsw:space": "cosine"},
        )

    def reset(self) -> None:
        try:
            self.client.delete_collection(COLLECTION_NAME)
        except Exception:
            pass
        self.collection = self._get_or_create_collection()

    def count(self) -> int:
        return self.collection.count()

    def list_documents(self) -> List[str]:
        if self.collection.count() == 0:
            return []
        payload = self.collection.get(include=["metadatas"])
        metadatas = payload.get("metadatas", []) if payload else []
        docs = sorted({item["document_name"] for item in metadatas if item and item.get("document_name")})
        return docs

    def add_documents(self, records: List[dict]) -> None:
        if not records:
            raise HTTPException(status_code=400, detail="No extractable text found in uploaded PDFs.")

        texts = [item["text"] for item in records]
        embeddings = self.model.encode(
            texts, convert_to_numpy=True, show_progress_bar=False, normalize_embeddings=True
        ).tolist()

        ids = [item["id"] for item in records]
        metadatas = [
            {
                "document_name": item["document_name"],
                "page_number": int(item["page_number"]),
                "paragraph_id": int(item["paragraph_id"]),
                "chunk_id": int(item["chunk_id"]),
                "language": item["language"],
            }
            for item in records
        ]

        with self.lock:
            self.collection.add(
                ids=ids,
                embeddings=embeddings,
                documents=texts,
                metadatas=metadatas,
            )

    def search(
        self,
        query: str,
        top_k: int,
        document_names: Optional[List[str]] = None,
        min_score: float = CONFIDENCE_DEFAULT,
        translate_to_english: bool = False,
    ) -> SearchResponse:
        with self.lock:
            if self.collection.count() == 0:
                raise HTTPException(status_code=400, detail="No indexed documents. Upload PDFs first.")

            available_docs = set(self.list_documents())
            filter_docs = set(document_names or [])
            if filter_docs:
                missing_docs = sorted(filter_docs - available_docs)
                if missing_docs:
                    raise HTTPException(status_code=404, detail=f"Document(s) not found: {', '.join(missing_docs)}")

            query_lang = detect_language(query)
            query_embedding = self.model.encode(
                [query], convert_to_numpy=True, show_progress_bar=False, normalize_embeddings=True
            )[0].tolist()
            query_tokens = tokenize(query)

            candidate_k = min(max(top_k * 20, 30), self.collection.count())
            where_filter = {"document_name": {"$in": sorted(filter_docs)}} if filter_docs else None
            raw = self.collection.query(
                query_embeddings=[query_embedding],
                n_results=candidate_k,
                include=["documents", "metadatas", "distances"],
                where=where_filter,
            )

            docs = raw.get("documents", [[]])[0]
            metadatas = raw.get("metadatas", [[]])[0]
            distances = raw.get("distances", [[]])[0]

            rescored = []
            seen = set()
            for text, metadata, distance in zip(docs, metadatas, distances):
                if not metadata or not text:
                    continue
                dedupe_key = (
                    metadata.get("document_name", ""),
                    metadata.get("page_number", -1),
                    metadata.get("paragraph_id", -1),
                    metadata.get("chunk_id", -1),
                    text[:120],
                )
                if dedupe_key in seen:
                    continue
                seen.add(dedupe_key)

                chunk_lang = str(metadata.get("language", "unknown"))
                semantic_score = max(0.0, min(1.0, 1.0 - float(distance)))
                kw_score = keyword_overlap_score(query_tokens, tokenize(text))
                language_boost = 0.08 if query_lang != "unknown" and chunk_lang == query_lang else 0.0
                combined_score = (0.74 * semantic_score) + (0.20 * kw_score) + language_boost
                rescored.append((combined_score, semantic_score, kw_score, text, metadata))

            rescored.sort(key=lambda item: item[0], reverse=True)
            top_items = rescored[:top_k]

            results: List[SearchResult] = []
            for score, semantic_score, kw_score, text, metadata in top_items:
                document_name = str(metadata.get("document_name"))
                page_number = to_int(metadata.get("page_number"), 1)
                paragraph_id = to_int(metadata.get("paragraph_id"), 1)
                chunk_id = to_int(metadata.get("chunk_id"), 1)
                language = str(metadata.get("language", "unknown"))
                reference = f"{document_name} | page {page_number} | para {paragraph_id}"
                highlight_term = build_highlight_term(text, query)
                pdf_url = f"/api/files/{quote(document_name)}#search={quote(highlight_term)}&page={page_number}"
                results.append(
                    SearchResult(
                        document_name=document_name,
                        page_number=page_number,
                        paragraph_id=paragraph_id,
                        chunk_id=chunk_id,
                        language=language,
                        score=score,
                        semantic_score=semantic_score,
                        keyword_score=kw_score,
                        snippet=text,
                        reference=reference,
                        pdf_url=pdf_url,
                        highlight_term=highlight_term,
                    )
                )

            if not results:
                return SearchResponse(
                    answer="No relevant answer found for that query.",
                    answer_language="unknown",
                    query_language=query_lang,
                    low_confidence=True,
                    message="No matching evidence chunks were found.",
                    results=[],
                )

            top_score = results[0].score
            low_confidence = top_score < min_score
            answer_lang = results[0].language

            if low_confidence:
                answer = "I could not find high-confidence evidence for this question. Check the cited chunks below."
                message = f"Top score {top_score:.3f} is below threshold {min_score:.3f}."
            else:
                answer_lines = [f"{idx}. {item.snippet} [{item.reference}]" for idx, item in enumerate(results[:3], start=1)]
                answer = "\n".join(answer_lines)
                message = None

            translated_answer = maybe_translate_to_english(answer) if translate_to_english else None
            return SearchResponse(
                answer=answer,
                answer_language=answer_lang,
                query_language=query_lang,
                translated_answer_en=translated_answer,
                low_confidence=low_confidence,
                message=message,
                results=results,
            )


def extract_pdf_records(file_path: Path, display_name: str) -> List[dict]:
    try:
        reader = PdfReader(str(file_path))
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Could not read {display_name}: {exc}") from exc

    records: List[dict] = []
    for page_idx, page in enumerate(reader.pages, start=1):
        raw_text = page.extract_text() or ""
        paragraphs = split_paragraphs(raw_text)
        if not paragraphs:
            fallback = clean_inline_text(raw_text)
            if fallback:
                paragraphs = [fallback]

        for paragraph_idx, paragraph in enumerate(paragraphs, start=1):
            paragraph_lang = detect_language(paragraph)
            pieces = chunk_long_paragraph(paragraph)
            for chunk_idx, piece in enumerate(pieces, start=1):
                records.append(
                    {
                        "id": str(uuid.uuid4()),
                        "document_name": display_name,
                        "page_number": page_idx,
                        "paragraph_id": paragraph_idx,
                        "chunk_id": chunk_idx,
                        "language": paragraph_lang,
                        "text": piece,
                    }
                )
    return records


app = FastAPI(title="AI Document Search API", version="3.0.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)
app.mount("/api/files", StaticFiles(directory=str(STORAGE_DIR)), name="files")

doc_index = DocumentIndex()
index_jobs: Dict[str, Dict[str, Any]] = {}
index_jobs_lock = Lock()


def set_job(job_id: str, **updates: Any) -> None:
    with index_jobs_lock:
        if job_id not in index_jobs:
            return
        index_jobs[job_id].update(updates)


def run_index_job(job_id: str, uploads: List[Dict[str, Any]]) -> None:
    try:
        set_job(job_id, status="processing", message="Extracting and indexing PDFs...")
        all_records: List[dict] = []
        indexed_docs: List[str] = []

        total = len(uploads)
        for idx, item in enumerate(uploads, start=1):
            safe_name = os.path.basename(item["filename"])
            target = STORAGE_DIR / safe_name
            target.write_bytes(item["content"])
            records = extract_pdf_records(target, safe_name)
            if records:
                all_records.extend(records)
                indexed_docs.append(safe_name)
            set_job(job_id, progress=idx, total=total)

        if not all_records:
            set_job(job_id, status="failed", message="No text could be extracted from uploaded PDFs.")
            return

        doc_index.reset()
        doc_index.add_documents(all_records)
        set_job(
            job_id,
            status="completed",
            message="PDFs indexed successfully in ChromaDB.",
            documents_indexed=sorted(set(indexed_docs)),
            chunks_indexed=len(all_records),
            progress=total,
            total=total,
        )
    except Exception as exc:
        set_job(job_id, status="failed", message=f"Indexing failed: {exc}")


@app.get("/api/health")
def health() -> dict:
    return {
        "status": "ok",
        "indexed_chunks": doc_index.count(),
        "embedding_model": EMBEDDING_MODEL_NAME,
        "auth_required": bool(API_KEY),
    }


@app.get("/api/documents")
def list_documents(_: None = Depends(require_api_key)) -> dict:
    docs = doc_index.list_documents()
    return {"documents": docs, "count": len(docs)}


@app.post("/api/index-pdfs")
async def index_pdfs(files: List[UploadFile] = File(...), _: None = Depends(require_api_key)) -> dict:
    pdf_files = [f for f in files if f.filename and f.filename.lower().endswith(".pdf")]
    if not pdf_files:
        raise HTTPException(status_code=400, detail="Upload at least one PDF file.")

    uploads: List[Dict[str, Any]] = []
    for file in pdf_files:
        uploads.append({"filename": file.filename, "content": await file.read()})

    job_id = str(uuid.uuid4())
    with index_jobs_lock:
        index_jobs[job_id] = {
            "job_id": job_id,
            "status": "queued",
            "message": "Job queued.",
            "documents_indexed": [],
            "chunks_indexed": 0,
            "progress": 0,
            "total": len(uploads),
        }

    Thread(target=run_index_job, args=(job_id, uploads), daemon=True).start()
    return {"job_id": job_id, "status": "queued", "message": "Indexing started."}


@app.get("/api/index-status/{job_id}", response_model=IndexJob)
def index_status(job_id: str, _: None = Depends(require_api_key)) -> IndexJob:
    with index_jobs_lock:
        job = index_jobs.get(job_id)
    if not job:
        raise HTTPException(status_code=404, detail="Job not found.")
    return IndexJob(**job)


@app.post("/api/search", response_model=SearchResponse)
def search_documents(payload: SearchRequest, _: None = Depends(require_api_key)) -> SearchResponse:
    doc_names = payload.document_names
    if not doc_names and payload.document_name:
        doc_names = [payload.document_name]
    return doc_index.search(
        query=payload.query,
        top_k=payload.top_k,
        document_names=doc_names,
        min_score=payload.min_score,
        translate_to_english=payload.translate_to_english,
    )
