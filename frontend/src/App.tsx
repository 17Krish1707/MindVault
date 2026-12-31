import { BackendStatus } from './components/BackendStatus';
import { API_BASE_URL } from './api/health';

const plannedCapabilities = [
  {
    title: 'Document Ingestion',
    description:
      'Upload research papers, technical manuals, and PDFs for asynchronous parsing and chunking.',
    stage: 'Planned',
  },
  {
    title: 'Hybrid Search & Reranking',
    description:
      'Combine semantic vector embeddings with keyword search and cross-encoder reranking.',
    stage: 'Planned',
  },
  {
    title: 'Cited Q&A & PDF Highlighting',
    description:
      'Ask grounded questions across your library with verifiable inline citations and page highlights.',
    stage: 'Planned',
  },
];

function App() {
  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-6 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-indigo-600 text-sm font-bold text-white shadow-sm">
              MV
            </div>
            <div>
              <h1 className="text-base font-semibold leading-tight text-slate-900">
                MindVault
              </h1>
              <p className="text-xs text-slate-500">
                Document Intelligence &amp; Research Platform
              </p>
            </div>
          </div>

          <BackendStatus />
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-6 py-12">
        <section className="rounded-2xl border border-slate-200 bg-white p-8 shadow-sm">
          <span className="inline-flex items-center rounded-full bg-indigo-50 px-3 py-1 text-xs font-medium text-indigo-700">
            Milestone 1.1 · Application Foundation
          </span>

          <h2 className="mt-4 max-w-2xl text-3xl font-semibold tracking-tight text-slate-900">
            Your workspace for grounded document research.
          </h2>
          <p className="mt-3 max-w-2xl text-base leading-relaxed text-slate-600">
            MindVault is initialized and ready for incremental development. The
            frontend shell is connected to the FastAPI health endpoint at{' '}
            <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-sm text-slate-800">
              {API_BASE_URL}/health
            </code>
            .
          </p>

          <div className="mt-8 grid gap-4 md:grid-cols-3">
            {plannedCapabilities.map((item) => (
              <div
                key={item.title}
                className="rounded-xl border border-slate-200 bg-slate-50/70 p-5"
              >
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-slate-900">
                    {item.title}
                  </h3>
                  <span className="rounded-full bg-slate-200/80 px-2 py-0.5 text-[11px] font-medium text-slate-600">
                    {item.stage}
                  </span>
                </div>
                <p className="mt-2 text-sm leading-relaxed text-slate-600">
                  {item.description}
                </p>
              </div>
            ))}
          </div>
        </section>

        <section className="mt-6 grid gap-4 sm:grid-cols-2">
          <div className="rounded-xl border border-slate-200 bg-white p-6">
            <h3 className="text-sm font-semibold text-slate-900">
              Documents Library
            </h3>
            <p className="mt-2 text-sm text-slate-500">
              No documents uploaded yet. Upload and indexing workflows will be
              added in upcoming milestones.
            </p>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-6">
            <h3 className="text-sm font-semibold text-slate-900">
              Research Assistant
            </h3>
            <p className="mt-2 text-sm text-slate-500">
              RAG-based question answering with source citations will appear here
              once the retrieval pipeline is in place.
            </p>
          </div>
        </section>
      </main>
    </div>
  );
}

export default App;
