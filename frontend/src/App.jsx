import { useEffect, useMemo, useState } from 'react'

const API_BASE = 'http://localhost:8000/api'
const API_ORIGIN = 'http://localhost:8000'

const withApiHeaders = (headers = {}) => {
  const apiKey = localStorage.getItem('apiKey') || ''
  if (apiKey) return { ...headers, 'X-API-Key': apiKey }
  return headers
}

const toAbsoluteUrl = (url) => {
  if (!url) return '#'
  if (url.startsWith('http://') || url.startsWith('https://')) return url
  return `${API_ORIGIN}${url}`
}

const buildViewerUrl = (result) => {
  const rawPdfUrl = toAbsoluteUrl(result.pdf_url || '').split('#')[0]
  const url = new URL('/pdf-viewer.html', window.location.origin)
  url.searchParams.set('file', rawPdfUrl)
  url.searchParams.set('page', String(result.page_number || 1))
  url.searchParams.set('q', result.highlight_term || '')
  return url.toString()
}

const createQueryItem = (text = '') => ({
  id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
  text,
})

function App() {
  const [files, setFiles] = useState([])
  const [queryItems, setQueryItems] = useState([createQueryItem('')])
  const [focusedQueryId, setFocusedQueryId] = useState(null)
  const [isIndexing, setIsIndexing] = useState(false)
  const [isSearching, setIsSearching] = useState(false)
  const [isListening, setIsListening] = useState(false)
  const [indexMessage, setIndexMessage] = useState('No documents indexed yet.')
  const [indexedDocuments, setIndexedDocuments] = useState([])
  const [selectedDocuments, setSelectedDocuments] = useState([])
  const [queryHistory, setQueryHistory] = useState([])
  const [translateToEnglish, setTranslateToEnglish] = useState(false)
  const [responseCards, setResponseCards] = useState([])

  const selectedCount = useMemo(() => files.length, [files])
  const activeQueries = useMemo(
    () => queryItems.map((item) => item.text.trim()).filter(Boolean),
    [queryItems],
  )

  const loadIndexedDocuments = async () => {
    try {
      const response = await fetch(`${API_BASE}/documents`, { headers: withApiHeaders() })
      if (!response.ok) return
      const data = await response.json()
      const docs = data.documents || []
      setIndexedDocuments(docs)
      setSelectedDocuments(docs)
    } catch {
      // Backend not running.
    }
  }

  useEffect(() => {
    loadIndexedDocuments()
  }, [])

  const onFileChange = (event) => {
    const selected = Array.from(event.target.files || []).filter((file) => file.name.toLowerCase().endsWith('.pdf'))
    setFiles(selected)
  }

  const pollIndexStatus = async (jobId) => {
    const maxAttempts = 120
    for (let i = 0; i < maxAttempts; i += 1) {
      await new Promise((resolve) => setTimeout(resolve, 1200))
      const statusResponse = await fetch(`${API_BASE}/index-status/${jobId}`, { headers: withApiHeaders() })
      const statusData = await statusResponse.json()
      if (!statusResponse.ok) throw new Error(statusData.detail || 'Could not get index status.')

      if (statusData.status === 'processing' || statusData.status === 'queued') {
        setIndexMessage(`${statusData.message} (${statusData.progress || 0}/${statusData.total || 0})`)
        continue
      }
      if (statusData.status === 'failed') throw new Error(statusData.message || 'Indexing failed.')
      if (statusData.status === 'completed') return statusData
    }

    throw new Error('Indexing timed out. Please retry.')
  }

  const indexDocuments = async () => {
    if (!files.length) {
      setIndexMessage('Please choose at least one PDF.')
      return
    }

    setIsIndexing(true)
    setIndexMessage('Uploading PDFs and starting indexing job...')
    const formData = new FormData()
    files.forEach((file) => formData.append('files', file))

    try {
      const response = await fetch(`${API_BASE}/index-pdfs`, {
        method: 'POST',
        headers: withApiHeaders(),
        body: formData,
      })
      const data = await response.json()
      if (!response.ok) throw new Error(data.detail || 'Failed to start indexing.')

      const finalStatus = await pollIndexStatus(data.job_id)
      setIndexMessage(`Indexed ${finalStatus.documents_indexed.length} PDFs with ${finalStatus.chunks_indexed} chunks.`)
      const docs = finalStatus.documents_indexed || []
      setIndexedDocuments(docs)
      setSelectedDocuments(docs)
      setResponseCards([])
    } catch (error) {
      setIndexMessage(error.message)
    } finally {
      setIsIndexing(false)
    }
  }

  const runSingleSearch = async (question) => {
    const isAllSelected = indexedDocuments.length > 0 && selectedDocuments.length === indexedDocuments.length
    const payload = {
      query: question,
      top_k: 6,
      translate_to_english: translateToEnglish,
      document_names: isAllSelected ? null : selectedDocuments,
    }

    const response = await fetch(`${API_BASE}/search`, {
      method: 'POST',
      headers: withApiHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(payload),
    })

    const data = await response.json()
    if (!response.ok) throw new Error(data.detail || 'Search failed.')
    return data
  }

  const runSearchAll = async () => {
    if (!activeQueries.length) return
    if (indexedDocuments.length > 0 && selectedDocuments.length === 0) {
      setResponseCards([
        {
          question: 'Validation',
          answer: 'Select at least one PDF from Search scope.',
          translated_answer_en: '',
          answer_language: 'unknown',
          query_language: 'unknown',
          message: '',
          low_confidence: true,
          results: [],
        },
      ])
      return
    }

    setIsSearching(true)

    try {
      const cards = []
      for (const question of activeQueries) {
        const data = await runSingleSearch(question)
        cards.push({ question, ...data })
      }
      setResponseCards(cards)
      setQueryHistory((prev) => {
        const merged = [...activeQueries, ...prev]
        return [...new Set(merged)].slice(0, 12)
      })
    } catch (error) {
      setResponseCards([
        {
          question: 'Error',
          answer: error.message,
          translated_answer_en: '',
          answer_language: 'unknown',
          query_language: 'unknown',
          message: '',
          low_confidence: true,
          results: [],
        },
      ])
    } finally {
      setIsSearching(false)
    }
  }

  const setQueryText = (id, value) => {
    setQueryItems((prev) => prev.map((item) => (item.id === id ? { ...item, text: value } : item)))
  }

  const addQueryInput = () => {
    setQueryItems((prev) => [...prev, createQueryItem('')])
  }

  const removeQueryInput = (id) => {
    setQueryItems((prev) => {
      if (prev.length === 1) return prev
      return prev.filter((item) => item.id !== id)
    })
  }

  const applyHistoryQuery = (question) => {
    setQueryItems([createQueryItem(question)])
  }

  const toggleDocument = (documentName) => {
    setSelectedDocuments((prev) => (prev.includes(documentName) ? prev.filter((doc) => doc !== documentName) : [...prev, documentName]))
  }

  const selectAllDocuments = () => setSelectedDocuments(indexedDocuments)
  const clearAllDocuments = () => setSelectedDocuments([])

  const voiceSearch = () => {
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition
    if (!SpeechRecognition) {
      setResponseCards([
        {
          question: 'Voice',
          answer: 'Voice search is not supported in this browser.',
          translated_answer_en: '',
          answer_language: 'unknown',
          query_language: 'unknown',
          message: '',
          low_confidence: true,
          results: [],
        },
      ])
      return
    }

    const recognition = new SpeechRecognition()
    recognition.lang = 'en-US'
    recognition.interimResults = false
    recognition.maxAlternatives = 1

    recognition.onstart = () => setIsListening(true)
    recognition.onend = () => setIsListening(false)
    recognition.onerror = () => {
      setIsListening(false)
    }

    recognition.onresult = (event) => {
      const transcript = event.results?.[0]?.[0]?.transcript || ''
      const targetId = focusedQueryId || queryItems[0]?.id
      if (!targetId) return
      setQueryItems((prev) => prev.map((item) => (item.id === targetId ? { ...item, text: transcript } : item)))
    }

    recognition.start()
  }

  return (
    <div className="min-h-screen px-4 py-8 md:px-8 lg:px-12">
      <div className="mx-auto max-w-7xl space-y-6">
        <header className="hero rounded-3xl border border-white/60 p-8 shadow-xl md:p-10">
          <div className="inline-flex items-center gap-2 rounded-full bg-white/70 px-3 py-1 text-xs font-semibold uppercase tracking-[0.16em] text-slate-700">
            TEXTA 
          </div>
          <h1 className="mt-4 text-3xl font-bold tracking-tight text-slate-900 md:text-5xl">Texta AI Knowledge Retrieval Platform</h1>
          <p className="mt-3 max-w-3xl text-sm text-slate-700 md:text-base">
            Professional AI search across multilingual document repositories with voice input, multi-question execution, and citation-grounded answers.
          </p>
        </header>

        <section className="grid gap-6 lg:grid-cols-12">
          <div className="panel lg:col-span-4">
            <h2 className="text-lg font-semibold">Document Indexing</h2>
            <p className="mt-1 text-sm text-slate-600">Upload a folder or multiple PDFs.</p>
            <div className="mt-4 space-y-3">
              <input
                type="file"
                multiple
                webkitdirectory="true"
                directory="true"
                accept=".pdf"
                onChange={onFileChange}
                className="block w-full text-sm file:mr-3 file:rounded-lg file:border-0 file:bg-[#0f172a] file:px-3 file:py-2 file:text-white"
              />
              <button
                onClick={indexDocuments}
                disabled={isIndexing || !selectedCount}
                className="w-full rounded-xl bg-[#0f172a] px-4 py-2 text-sm font-medium text-white transition hover:bg-[#1e293b] disabled:cursor-not-allowed disabled:opacity-60"
              >
                {isIndexing ? 'Indexing...' : `Index ${selectedCount || ''} PDFs`}
              </button>
            </div>
            <p className="mt-3 text-sm text-slate-700">{indexMessage}</p>
          </div>

          <div className="panel lg:col-span-8">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-lg font-semibold">Ask Multiple Questions</h2>
              <div className="flex items-center gap-2">
                <button
                  onClick={voiceSearch}
                  className="rounded-xl bg-[#99f6e4] px-4 py-2 text-sm font-semibold text-slate-900 hover:bg-[#5eead4]"
                >
                  {isListening ? 'Listening...' : 'Voice'}
                </button>
                <button
                  onClick={addQueryInput}
                  className="rounded-xl bg-slate-100 px-3 py-2 text-sm font-bold text-slate-800 hover:bg-slate-200"
                >
                  + Add Query
                </button>
              </div>
            </div>

            <label className="mt-4 block text-xs font-semibold uppercase tracking-[0.12em] text-slate-500">Search scope</label>
            <div className="mt-1 rounded-xl border border-slate-200 bg-slate-50 p-3">
              <div className="mb-2 flex flex-wrap items-center gap-2">
                <button onClick={selectAllDocuments} type="button" className="chip-btn">Select all</button>
                <button onClick={clearAllDocuments} type="button" className="chip-btn">Clear</button>
                <span className="text-xs text-slate-600">{selectedDocuments.length} selected</span>
              </div>
              <div className="max-h-28 space-y-1 overflow-y-auto pr-1">
                {indexedDocuments.map((doc) => (
                  <label key={doc} className="flex items-center gap-2 text-sm text-slate-700">
                    <input
                      type="checkbox"
                      checked={selectedDocuments.includes(doc)}
                      onChange={() => toggleDocument(doc)}
                      className="h-4 w-4 rounded border-slate-300"
                    />
                    <span className="truncate">{doc}</span>
                  </label>
                ))}
                {indexedDocuments.length === 0 && <p className="text-sm text-slate-500">No indexed PDFs yet.</p>}
              </div>
            </div>

            <div className="mt-4 flex items-center gap-2">
              <input
                type="checkbox"
                checked={translateToEnglish}
                onChange={(e) => setTranslateToEnglish(e.target.checked)}
                className="h-4 w-4"
              />
              <span className="text-sm text-slate-700">Translate answer to English</span>
            </div>

            <div className="mt-4 space-y-3">
              {queryItems.map((item, idx) => (
                <div key={item.id} className="flex items-center gap-2">
                  <input
                    type="text"
                    value={item.text}
                    onChange={(e) => setQueryText(item.id, e.target.value)}
                    onFocus={() => setFocusedQueryId(item.id)}
                    onKeyDown={(e) => e.key === 'Enter' && runSearchAll()}
                    placeholder={`Question ${idx + 1}`}
                    className="flex-1 rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm outline-none focus:ring-2 focus:ring-cyan-200"
                  />
                  <button
                    onClick={() => removeQueryInput(item.id)}
                    className="rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-700 hover:bg-slate-100"
                    type="button"
                  >
                    Remove
                  </button>
                </div>
              ))}
            </div>

            <button
              onClick={runSearchAll}
              disabled={isSearching || activeQueries.length === 0}
              className="mt-4 w-full rounded-xl bg-gradient-to-r from-[#0f172a] to-[#155e75] px-4 py-2 text-sm font-semibold text-white hover:opacity-95 disabled:opacity-60"
            >
              {isSearching ? 'Searching...' : `Search ${activeQueries.length || ''} Question(s)`}
            </button>

            <div className="mt-4 flex flex-wrap gap-2">
              {queryHistory.map((item) => (
                <button key={item} onClick={() => applyHistoryQuery(item)} className="chip-btn" type="button">
                  {item}
                </button>
              ))}
            </div>
          </div>
        </section>

        <section className="space-y-4">
          {responseCards.length === 0 && (
            <div className="panel text-sm text-slate-600">Run one or more questions to view cited answers.</div>
          )}

          {responseCards.map((card, cardIdx) => (
            <article key={`${card.question}-${cardIdx}`} className="panel">
              <p className="text-xs font-semibold uppercase tracking-[0.1em] text-slate-500">Question {cardIdx + 1}</p>
              <h3 className="mt-1 text-base font-semibold text-slate-900">{card.question}</h3>
              <p className="mt-1 text-xs text-slate-500">Query language: {card.query_language} | Answer language: {card.answer_language}</p>
              {card.message && <p className="mt-2 text-xs font-semibold text-amber-700">{card.message}</p>}
              <p className="mt-2 whitespace-pre-line text-sm leading-relaxed text-slate-800">{card.answer}</p>

              {card.translated_answer_en && (
                <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50 p-3">
                  <p className="text-xs font-semibold uppercase tracking-[0.1em] text-slate-500">English translation</p>
                  <p className="mt-1 whitespace-pre-line text-sm text-slate-800">{card.translated_answer_en}</p>
                </div>
              )}

              <div className="mt-4 space-y-3">
                {(card.results || []).map((result, idx) => (
                  <div key={`${cardIdx}-${result.document_name}-${result.page_number}-${idx}`} className="rounded-xl border border-slate-200 bg-white p-4">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
                      <span className="rounded-md bg-slate-100 px-2 py-1 font-semibold">{result.document_name}</span>
                      <span>Page {result.page_number}</span>
                      <span>Para {result.paragraph_id}</span>
                      <span>Lang {result.language}</span>
                      <span>Score {Number(result.score).toFixed(3)}</span>
                    </div>
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      <span className="text-sm font-medium text-slate-700">Ref: {result.reference}</span>
                      <a
                        href={buildViewerUrl(result)}
                        target="_blank"
                        rel="noreferrer"
                        className="rounded-md border border-slate-300 px-2 py-1 text-xs text-slate-700 hover:bg-slate-50"
                      >
                        Open Highlighted PDF
                      </a>
                    </div>
                    <p className="mt-2 text-sm leading-relaxed text-slate-800">{result.snippet}</p>
                  </div>
                ))}
              </div>
            </article>
          ))}
        </section>
      </div>
    </div>
  )
}

export default App
