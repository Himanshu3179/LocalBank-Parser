import { useState, useCallback } from "react";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  Cell,
} from "recharts";

// ─── Types ────────────────────────────────────────────────────────────────────

interface Transaction {
  date: string;
  description: string;
  debit: number;
  credit: number;
  balance: number;
  category: string;
}

interface AnalyzeResult {
  total_income: number;
  total_spend: number;
  net_balance: number;
  spending_by_category: Record<string, number>;
  transactions: Transaction[];
  error?: string;
  message?: string;
}

interface AiInsight {
  type: "positive" | "warning" | "info";
  title: string;
  body: string;
}

interface AiInsightsResult {
  summary: string;
  health_score: number;
  health_label: string;
  insights: AiInsight[];
  top_spending_note: string;
  recommendations: string[];
  smart_categories?: Record<string, string>;
  model_used?: string;
  error?: string;
  message?: string;
}

type Page = "analyzer" | "remove-password";

// ─── Constants ────────────────────────────────────────────────────────────────

const CHART_COLORS = ["#3b82f6", "#10b981", "#f59e0b", "#ef4444", "#8b5cf6", "#06b6d4", "#f97316", "#84cc16", "#ec4899", "#14b8a6"];

function fmt(n: number) {
  return new Intl.NumberFormat("en-AU", { style: "currency", currency: "AUD" }).format(n);
}

// ─── App ──────────────────────────────────────────────────────────────────────

export default function App() {
  const [page, setPage] = useState<Page>("analyzer");

  return (
    <div className="min-h-screen bg-gray-50 flex">
      <Sidebar active={page} onNavigate={setPage} />
      <div className="flex-1 flex flex-col min-w-0">
        <header className="bg-white border-b border-gray-200 px-6 py-3 flex items-center gap-2">
          <span className="text-xs text-gray-400">All processing is local — your files never leave this device.</span>
        </header>
        <main className="flex-1 p-6 max-w-5xl w-full mx-auto">
          {page === "analyzer" ? <AnalyzerPage /> : <RemovePasswordPage />}
        </main>
      </div>
    </div>
  );
}

// ─── Sidebar ──────────────────────────────────────────────────────────────────

function Sidebar({ active, onNavigate }: { active: Page; onNavigate: (p: Page) => void }) {
  const items: { id: Page; label: string; icon: React.ReactNode }[] = [
    {
      id: "analyzer",
      label: "Statement Analyzer",
      icon: (
        <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z" />
        </svg>
      ),
    },
    {
      id: "remove-password",
      label: "Remove PDF Password",
      icon: (
        <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 11V7a4 4 0 118 0m-4 8v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2z" />
        </svg>
      ),
    },
  ];

  return (
    <aside className="w-56 bg-white border-r border-gray-200 flex flex-col shrink-0">
      <div className="px-4 py-4 border-b border-gray-100 flex items-center gap-2">
        <div className="w-7 h-7 rounded-lg bg-blue-600 flex items-center justify-center shrink-0">
          <svg className="w-3.5 h-3.5 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z" />
          </svg>
        </div>
        <span className="font-semibold text-sm tracking-tight">LocalBank Parser</span>
      </div>

      <nav className="flex-1 px-2 py-3 space-y-0.5">
        <p className="px-2 py-1 text-xs font-semibold text-gray-400 uppercase tracking-wider">Tools</p>
        {items.map((item) => (
          <button
            key={item.id}
            onClick={() => onNavigate(item.id)}
            className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm text-left transition-colors ${
              active === item.id
                ? "bg-blue-50 text-blue-700 font-medium"
                : "text-gray-600 hover:bg-gray-100"
            }`}
          >
            {item.icon}
            {item.label}
          </button>
        ))}
      </nav>
    </aside>
  );
}

// ─── Analyzer Page ────────────────────────────────────────────────────────────

function AnalyzerPage() {
  const [dragging, setDragging] = useState(false);
  const [loading, setLoading] = useState(false);
  const [data, setData] = useState<AnalyzeResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");

  // password flow
  const [needsPassword, setNeedsPassword] = useState(false);
  const [wrongPassword, setWrongPassword] = useState(false);
  const [password, setPassword] = useState("");
  const [pendingFile, setPendingFile] = useState<File | null>(null);
  const [downloadLoading, setDownloadLoading] = useState(false);

  // ai insights
  const [aiData, setAiData] = useState<AiInsightsResult | null>(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);

  async function fetchAiInsights(analysisResult: AnalyzeResult) {
    setAiLoading(true);
    setAiError(null);
    setAiData(null);
    try {
      const res = await fetch("http://localhost:8000/api/ai-insights", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(analysisResult),
      });
      const json: AiInsightsResult = await res.json();
      if (json.error) {
        setAiError(json.message ?? "AI analysis unavailable.");
      } else {
        setAiData(json);
        // Apply AI smart categories back to transactions
        if (json.smart_categories && Object.keys(json.smart_categories).length > 0) {
          const sc = json.smart_categories;
          const updatedTxns = analysisResult.transactions.map((t) =>
            sc[t.description] ? { ...t, category: sc[t.description] } : t
          );
          const updatedByCategory: Record<string, number> = {};
          for (const t of updatedTxns) {
            if (t.debit > 0) {
              updatedByCategory[t.category] = (updatedByCategory[t.category] ?? 0) + t.debit;
            }
          }
          setData({
            ...analysisResult,
            transactions: updatedTxns,
            spending_by_category: Object.fromEntries(
              Object.entries(updatedByCategory).map(([k, v]) => [k, Math.round(v * 100) / 100])
            ),
          });
        }
      }
    } catch {
      setAiError("AI analysis unavailable.");
    } finally {
      setAiLoading(false);
    }
  }

  async function uploadFile(file: File, pwd = "") {
    setLoading(true);
    setWrongPassword(false);
    setError(null);
    setData(null);
    setAiData(null);
    setAiError(null);
    const form = new FormData();
    form.append("file", file);
    form.append("password", pwd);
    try {
      const res = await fetch("http://localhost:8000/api/analyze", { method: "POST", body: form });
      const json: AnalyzeResult = await res.json();
      if (json.error === "password_required") {
        setPendingFile(file);
        setNeedsPassword(true);
      } else if (json.error === "wrong_password") {
        setWrongPassword(true);
        setPassword("");
      } else if (json.error) {
        setError(json.message ?? json.error);
        setNeedsPassword(false);
      } else {
        setData(json);
        setNeedsPassword(false);
        setWrongPassword(false);
        setPendingFile(null);
        setPassword("");
        fetchAiInsights(json); // fire-and-forget — doesn't block the dashboard
      }
    } catch {
      setError("Could not connect to backend. Make sure it is running on :8000.");
    } finally {
      setLoading(false);
    }
  }

  async function downloadUnlocked() {
    if (!pendingFile || !password) return;
    setDownloadLoading(true);
    const form = new FormData();
    form.append("file", pendingFile);
    form.append("password", password);
    try {
      const res = await fetch("http://localhost:8000/api/remove-password", { method: "POST", body: form });
      if (res.ok) {
        const blob = await res.blob();
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        const disposition = res.headers.get("Content-Disposition") ?? "";
        const match = disposition.match(/filename="([^"]+)"/);
        a.download = match?.[1] ?? "unlocked.pdf";
        a.click();
        URL.revokeObjectURL(url);
      } else {
        const json = await res.json();
        setWrongPassword(true);
        setError(json.message ?? "Wrong password.");
      }
    } catch {
      setError("Could not connect to backend.");
    } finally {
      setDownloadLoading(false);
    }
  }

  function resetToUpload() {
    setNeedsPassword(false);
    setWrongPassword(false);
    setPendingFile(null);
    setPassword("");
    setError(null);
  }

  const onDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    setDragging(false);
    const file = e.dataTransfer.files[0];
    if (file) { resetToUpload(); uploadFile(file); }
  }, []);

  const onFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) { resetToUpload(); uploadFile(file); }
  };

  const chartData = data
    ? Object.entries(data.spending_by_category).map(([name, value]) => ({ name, value }))
    : [];

  const filtered = data
    ? data.transactions.filter((t) => t.description.toLowerCase().includes(search.toLowerCase()))
    : [];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-lg font-semibold text-gray-800">Statement Analyzer</h1>
        <p className="text-sm text-gray-400 mt-0.5">Upload a bank statement PDF to see a breakdown of your transactions.</p>
      </div>

      {/* Upload / Password zone */}
      {!data && (
        <>
          {needsPassword ? (
            <PasswordPrompt
              fileName={pendingFile?.name ?? ""}
              password={password}
              wrongPassword={wrongPassword}
              analyzeLoading={loading}
              downloadLoading={downloadLoading}
              onPasswordChange={(v) => { setPassword(v); setWrongPassword(false); }}
              onAnalyze={() => pendingFile && uploadFile(pendingFile, password)}
              onDownload={downloadUnlocked}
              onCancel={resetToUpload}
            />
          ) : (
            <div
              onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
              onDragLeave={() => setDragging(false)}
              onDrop={onDrop}
              className={`border-2 border-dashed rounded-xl p-10 text-center transition-colors ${
                dragging ? "border-blue-500 bg-blue-50" : "border-gray-300 bg-white hover:border-blue-400"
              }`}
            >
              {loading ? (
                <div className="flex flex-col items-center gap-3">
                  <div className="w-10 h-10 border-4 border-blue-500 border-t-transparent rounded-full animate-spin" />
                  <p className="text-gray-500 text-sm">Analysing your statement…</p>
                </div>
              ) : (
                <>
                  <svg className="mx-auto w-10 h-10 text-gray-400 mb-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M7 16a4 4 0 01-.88-7.903A5 5 0 1115.9 6L16 6a5 5 0 011 9.9M15 13l-3-3m0 0l-3 3m3-3v12" />
                  </svg>
                  <p className="text-gray-600 font-medium">Drag & drop your bank statement PDF</p>
                  <p className="text-gray-400 text-sm mt-1 mb-4">or click to browse</p>
                  <label className="cursor-pointer inline-block px-4 py-2 bg-blue-600 text-white text-sm rounded-lg hover:bg-blue-700 transition-colors">
                    Choose File
                    <input type="file" accept=".pdf" className="hidden" onChange={onFileChange} />
                  </label>
                </>
              )}
            </div>
          )}

          {error && !needsPassword && (
            <div className="bg-red-50 border border-red-200 text-red-700 rounded-lg px-4 py-3 text-sm">{error}</div>
          )}
        </>
      )}

      {data && (
        <>
          {/* Reset button */}
          <div className="flex justify-end">
            <button
              onClick={() => { setData(null); setAiData(null); setAiError(null); setError(null); setSearch(""); }}
              className="text-xs text-gray-400 hover:text-gray-600 underline"
            >
              ← Upload another file
            </button>
          </div>

          {/* Summary Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <SummaryCard label="Total Income" value={fmt(data.total_income)} color="green" />
            <SummaryCard label="Total Spend" value={fmt(data.total_spend)} color="red" />
            <SummaryCard label="Net Balance" value={fmt(data.net_balance)} color={data.net_balance >= 0 ? "blue" : "red"} />
          </div>

          {/* AI Insights */}
          <AiInsightsSection loading={aiLoading} data={aiData} error={aiError} />

          {/* Chart */}
          {chartData.length > 0 && (
            <div className="bg-white rounded-xl border border-gray-200 p-6">
              <h2 className="text-xs font-semibold text-gray-400 uppercase tracking-wide mb-4">Spending by Category</h2>
              <ResponsiveContainer width="100%" height={220}>
                <BarChart data={chartData} margin={{ top: 0, right: 0, left: 10, bottom: 0 }}>
                  <XAxis dataKey="name" tick={{ fontSize: 12 }} axisLine={false} tickLine={false} />
                  <YAxis tick={{ fontSize: 12 }} axisLine={false} tickLine={false} tickFormatter={(v) => `$${v}`} />
                  <Tooltip formatter={(v: number) => fmt(v)} />
                  <Bar dataKey="value" radius={[4, 4, 0, 0]}>
                    {chartData.map((_, i) => <Cell key={i} fill={CHART_COLORS[i % CHART_COLORS.length]} />)}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}

          {/* Transaction Table */}
          <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
            <div className="px-6 py-4 border-b border-gray-100 flex items-center gap-4">
              <h2 className="text-xs font-semibold text-gray-400 uppercase tracking-wide flex-1">
                Transactions ({filtered.length})
              </h2>
              <input
                type="text"
                placeholder="Search description…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="border border-gray-200 rounded-lg px-3 py-1.5 text-sm w-56 focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="bg-gray-50 text-left text-xs font-semibold text-gray-400 uppercase tracking-wide">
                    <th className="px-4 py-3">Date</th>
                    <th className="px-4 py-3">Description</th>
                    <th className="px-4 py-3">Category</th>
                    <th className="px-4 py-3 text-right">Debit</th>
                    <th className="px-4 py-3 text-right">Credit</th>
                    <th className="px-4 py-3 text-right">Balance</th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.length === 0 ? (
                    <tr><td colSpan={6} className="px-4 py-6 text-center text-gray-400">No transactions match your search.</td></tr>
                  ) : (
                    filtered.map((t, i) => (
                      <tr key={i} className="border-t border-gray-50 hover:bg-gray-50 transition-colors">
                        <td className="px-4 py-3 text-gray-500 whitespace-nowrap">{t.date}</td>
                        <td className="px-4 py-3 max-w-xs truncate">{t.description}</td>
                        <td className="px-4 py-3">
                          <span className="inline-block px-2 py-0.5 rounded-full text-xs bg-blue-50 text-blue-700 font-medium">{t.category}</span>
                        </td>
                        <td className="px-4 py-3 text-right text-red-500 font-medium">{t.debit > 0 ? fmt(t.debit) : "—"}</td>
                        <td className="px-4 py-3 text-right text-green-600 font-medium">{t.credit > 0 ? fmt(t.credit) : "—"}</td>
                        <td className="px-4 py-3 text-right text-gray-600">{t.balance > 0 ? fmt(t.balance) : "—"}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

// ─── Remove Password Page ─────────────────────────────────────────────────────

function RemovePasswordPage() {
  const [dragging, setDragging] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  function selectFile(f: File) {
    setFile(f);
    setError(null);
    setDone(false);
  }

  const onDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    setDragging(false);
    const f = e.dataTransfer.files[0];
    if (f) selectFile(f);
  }, []);

  const onFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (f) selectFile(f);
  };

  async function handleRemove() {
    if (!file || !password) return;
    setLoading(true);
    setError(null);
    setDone(false);

    const form = new FormData();
    form.append("file", file);
    form.append("password", password);

    try {
      const res = await fetch("http://localhost:8000/api/remove-password", { method: "POST", body: form });

      if (res.ok) {
        // Trigger browser download
        const blob = await res.blob();
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        const disposition = res.headers.get("Content-Disposition") ?? "";
        const match = disposition.match(/filename="([^"]+)"/);
        a.download = match?.[1] ?? "unlocked.pdf";
        a.click();
        URL.revokeObjectURL(url);
        setDone(true);
      } else {
        const json = await res.json();
        setError(json.message ?? "Failed to remove password.");
      }
    } catch {
      setError("Could not connect to backend. Make sure it is running on :8000.");
    } finally {
      setLoading(false);
    }
  }

  function reset() {
    setFile(null);
    setPassword("");
    setError(null);
    setDone(false);
  }

  return (
    <div className="space-y-6 max-w-lg">
      <div>
        <h1 className="text-lg font-semibold text-gray-800">Remove PDF Password</h1>
        <p className="text-sm text-gray-400 mt-0.5">
          Unlock a password-protected PDF and download an unprotected copy. Everything stays in memory — nothing is saved on the server.
        </p>
      </div>

      {done ? (
        <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-8 text-center space-y-3">
          <div className="w-12 h-12 rounded-full bg-emerald-100 flex items-center justify-center mx-auto">
            <svg className="w-6 h-6 text-emerald-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
            </svg>
          </div>
          <p className="font-medium text-emerald-800">Download started!</p>
          <p className="text-sm text-emerald-600">Your unlocked PDF has been saved to your downloads folder.</p>
          <button onClick={reset} className="mt-2 text-xs text-emerald-700 underline hover:text-emerald-900">
            Remove password from another file
          </button>
        </div>
      ) : (
        <>
          {/* Drop zone */}
          <div
            onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
            onDragLeave={() => setDragging(false)}
            onDrop={onDrop}
            className={`border-2 border-dashed rounded-xl p-8 text-center transition-colors ${
              dragging ? "border-blue-500 bg-blue-50" : file ? "border-emerald-400 bg-emerald-50" : "border-gray-300 bg-white hover:border-blue-400"
            }`}
          >
            {file ? (
              <div className="flex items-center justify-center gap-3">
                <svg className="w-8 h-8 text-emerald-500 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                </svg>
                <div className="text-left">
                  <p className="text-sm font-medium text-gray-700 truncate max-w-xs">{file.name}</p>
                  <button onClick={reset} className="text-xs text-gray-400 hover:text-gray-600 underline">Change file</button>
                </div>
              </div>
            ) : (
              <>
                <svg className="mx-auto w-10 h-10 text-gray-400 mb-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" />
                </svg>
                <p className="text-gray-600 font-medium">Drop your password-protected PDF here</p>
                <p className="text-gray-400 text-sm mt-1 mb-4">or click to browse</p>
                <label className="cursor-pointer inline-block px-4 py-2 bg-blue-600 text-white text-sm rounded-lg hover:bg-blue-700 transition-colors">
                  Choose File
                  <input type="file" accept=".pdf" className="hidden" onChange={onFileChange} />
                </label>
              </>
            )}
          </div>

          {/* Password input */}
          {file && (
            <div className="bg-white border border-gray-200 rounded-xl p-5 space-y-4">
              <label className="block text-sm font-medium text-gray-700">
                PDF Password
              </label>
              <input
                type="password"
                placeholder="Enter the PDF password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && handleRemove()}
                className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                autoFocus
              />
              <button
                onClick={handleRemove}
                disabled={!password || loading}
                className="w-full py-2.5 bg-blue-600 text-white text-sm font-medium rounded-lg hover:bg-blue-700 disabled:opacity-40 transition-colors flex items-center justify-center gap-2"
              >
                {loading ? (
                  <>
                    <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                    Removing password…
                  </>
                ) : (
                  <>
                    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 11V7a4 4 0 118 0m-4 8v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2z" />
                    </svg>
                    Remove Password & Download
                  </>
                )}
              </button>
            </div>
          )}

          {error && (
            <div className="bg-red-50 border border-red-200 text-red-700 rounded-lg px-4 py-3 text-sm">{error}</div>
          )}
        </>
      )}
    </div>
  );
}

// ─── AI Insights Section ─────────────────────────────────────────────────────

const HEALTH_CONFIG: Record<string, { color: string; ring: string; bg: string; text: string }> = {
  Excellent: { color: "text-emerald-600", ring: "border-emerald-500", bg: "bg-emerald-50", text: "text-emerald-700" },
  Good:      { color: "text-blue-600",    ring: "border-blue-500",    bg: "bg-blue-50",    text: "text-blue-700"    },
  Fair:      { color: "text-amber-600",   ring: "border-amber-500",   bg: "bg-amber-50",   text: "text-amber-700"   },
  Poor:      { color: "text-red-600",     ring: "border-red-500",     bg: "bg-red-50",     text: "text-red-700"     },
};

const INSIGHT_CONFIG = {
  positive: { border: "border-l-emerald-400", bg: "bg-emerald-50", icon: "text-emerald-500", label: "bg-emerald-100 text-emerald-700" },
  warning:  { border: "border-l-amber-400",   bg: "bg-amber-50",   icon: "text-amber-500",   label: "bg-amber-100 text-amber-700"     },
  info:     { border: "border-l-blue-400",    bg: "bg-blue-50",    icon: "text-blue-500",    label: "bg-blue-100 text-blue-700"       },
};

function InsightIcon({ type }: { type: AiInsight["type"] }) {
  if (type === "positive") return (
    <svg className="w-4 h-4 shrink-0 mt-0.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M5 13l4 4L19 7" />
    </svg>
  );
  if (type === "warning") return (
    <svg className="w-4 h-4 shrink-0 mt-0.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z" />
    </svg>
  );
  return (
    <svg className="w-4 h-4 shrink-0 mt-0.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
    </svg>
  );
}

function AiInsightsSection({ loading, data, error }: {
  loading: boolean;
  data: AiInsightsResult | null;
  error: string | null;
}) {
  if (!loading && !data && !error) return null;

  if (loading) return (
    <div className="bg-white border border-gray-200 rounded-xl p-6 space-y-4 animate-pulse">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <div className="w-5 h-5 bg-gray-200 rounded" />
          <div className="h-4 w-32 bg-gray-200 rounded" />
        </div>
        <div className="h-4 w-24 bg-gray-100 rounded-full" />
      </div>
      <div className="h-3 w-full bg-gray-100 rounded" />
      <div className="h-3 w-4/5 bg-gray-100 rounded" />
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
        {[...Array(4)].map((_, i) => <div key={i} className="h-16 bg-gray-50 rounded-lg border border-gray-100" />)}
      </div>
    </div>
  );

  if (error) return (
    <div className="bg-gray-50 border border-gray-200 rounded-xl px-5 py-3 flex items-center gap-2 text-sm text-gray-400">
      <svg className="w-4 h-4 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
      </svg>
      AI insights unavailable — {error}
    </div>
  );

  if (!data) return null;

  const hc = HEALTH_CONFIG[data.health_label] ?? HEALTH_CONFIG.Fair;

  return (
    <div className="bg-white border border-gray-200 rounded-xl overflow-hidden">
      {/* Header */}
      <div className="px-6 py-4 border-b border-gray-100 flex items-center gap-3">
        <div className="flex items-center gap-2 flex-1">
          <svg className="w-4 h-4 text-violet-500" fill="currentColor" viewBox="0 0 20 20">
            <path d="M9.049 2.927c.3-.921 1.603-.921 1.902 0l1.07 3.292a1 1 0 00.95.69h3.462c.969 0 1.371 1.24.588 1.81l-2.8 2.034a1 1 0 00-.364 1.118l1.07 3.292c.3.921-.755 1.688-1.54 1.118l-2.8-2.034a1 1 0 00-1.175 0l-2.8 2.034c-.784.57-1.838-.197-1.539-1.118l1.07-3.292a1 1 0 00-.364-1.118L2.98 8.72c-.783-.57-.38-1.81.588-1.81h3.461a1 1 0 00.951-.69l1.07-3.292z" />
          </svg>
          <span className="text-xs font-semibold text-gray-500 uppercase tracking-wide">AI Insights</span>
        </div>
        {/* Health score badge */}
        <div className={`flex items-center gap-2 px-3 py-1 rounded-full border ${hc.ring} ${hc.bg}`}>
          <span className={`text-lg font-bold ${hc.color}`}>{data.health_score}</span>
          <span className={`text-xs font-semibold ${hc.text}`}>{data.health_label}</span>
        </div>
        {data.model_used && (
          <span className="text-xs text-gray-300 hidden sm:block">{data.model_used}</span>
        )}
      </div>

      <div className="px-6 py-5 space-y-5">
        {/* Summary */}
        <p className="text-sm text-gray-600 leading-relaxed">{data.summary}</p>

        {/* Top spending note */}
        {data.top_spending_note && (
          <div className="flex items-start gap-2 bg-gray-50 rounded-lg px-4 py-3">
            <svg className="w-4 h-4 text-gray-400 shrink-0 mt-0.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z" />
            </svg>
            <p className="text-sm text-gray-500">{data.top_spending_note}</p>
          </div>
        )}

        {/* Insights grid */}
        {data.insights?.length > 0 && (
          <div>
            <p className="text-xs font-semibold text-gray-400 uppercase tracking-wide mb-3">Key Observations</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {data.insights.map((ins, i) => {
                const ic = INSIGHT_CONFIG[ins.type] ?? INSIGHT_CONFIG.info;
                return (
                  <div key={i} className={`border-l-4 ${ic.border} ${ic.bg} rounded-r-lg px-4 py-3 flex gap-3`}>
                    <span className={ic.icon}><InsightIcon type={ins.type} /></span>
                    <div>
                      <p className="text-sm font-semibold text-gray-700">{ins.title}</p>
                      <p className="text-xs text-gray-500 mt-0.5 leading-relaxed">{ins.body}</p>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Recommendations */}
        {data.recommendations?.length > 0 && (
          <div>
            <p className="text-xs font-semibold text-gray-400 uppercase tracking-wide mb-3">Recommendations</p>
            <ul className="space-y-2">
              {data.recommendations.map((rec, i) => (
                <li key={i} className="flex items-start gap-2.5 text-sm text-gray-600">
                  <span className="mt-1.5 w-1.5 h-1.5 rounded-full bg-violet-400 shrink-0" />
                  {rec}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </div>
  );
}

// ─── Password Prompt ──────────────────────────────────────────────────────────

function PasswordPrompt({
  fileName,
  password,
  wrongPassword,
  analyzeLoading,
  downloadLoading,
  onPasswordChange,
  onAnalyze,
  onDownload,
  onCancel,
}: {
  fileName: string;
  password: string;
  wrongPassword: boolean;
  analyzeLoading: boolean;
  downloadLoading: boolean;
  onPasswordChange: (v: string) => void;
  onAnalyze: () => void;
  onDownload: () => void;
  onCancel: () => void;
}) {
  const busy = analyzeLoading || downloadLoading;
  return (
    <div className="bg-white border border-amber-200 rounded-xl overflow-hidden">
      {/* Top banner */}
      <div className="bg-amber-50 border-b border-amber-200 px-6 py-4 flex items-center gap-3">
        <div className="w-9 h-9 rounded-full bg-amber-100 flex items-center justify-center shrink-0">
          <svg className="w-5 h-5 text-amber-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" />
          </svg>
        </div>
        <div>
          <p className="text-sm font-semibold text-amber-800">Password-protected PDF</p>
          <p className="text-xs text-amber-600 mt-0.5 truncate max-w-xs">{fileName}</p>
        </div>
      </div>

      {/* Body */}
      <div className="px-6 py-5 space-y-4">
        <p className="text-sm text-gray-600">
          This file is locked. Enter the password to analyse it directly, or download an unlocked copy to your device.
        </p>

        <div className="space-y-1.5">
          <input
            type="password"
            placeholder="Enter PDF password…"
            value={password}
            onChange={(e) => onPasswordChange(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && !busy && password && onAnalyze()}
            className={`w-full border rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 transition-colors ${
              wrongPassword
                ? "border-red-400 focus:ring-red-300 bg-red-50"
                : "border-gray-200 focus:ring-blue-500"
            }`}
            autoFocus
          />
          {wrongPassword && (
            <p className="text-xs text-red-500 flex items-center gap-1">
              <svg className="w-3.5 h-3.5 shrink-0" fill="currentColor" viewBox="0 0 20 20">
                <path fillRule="evenodd" d="M18 10a8 8 0 11-16 0 8 8 0 0116 0zm-7 4a1 1 0 11-2 0 1 1 0 012 0zm-1-9a1 1 0 00-1 1v4a1 1 0 102 0V6a1 1 0 00-1-1z" clipRule="evenodd" />
              </svg>
              Incorrect password. Please try again.
            </p>
          )}
        </div>

        {/* Action buttons */}
        <div className="flex gap-2 pt-1">
          <button
            onClick={onAnalyze}
            disabled={!password || busy}
            className="flex-1 py-2.5 bg-blue-600 text-white text-sm font-medium rounded-lg hover:bg-blue-700 disabled:opacity-40 transition-colors flex items-center justify-center gap-2"
          >
            {analyzeLoading ? (
              <><div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" /> Analysing…</>
            ) : (
              <><svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z" /></svg> Unlock & Analyse</>
            )}
          </button>
          <button
            onClick={onDownload}
            disabled={!password || busy}
            title="Download an unlocked copy of this PDF"
            className="px-4 py-2.5 border border-gray-200 text-gray-600 text-sm font-medium rounded-lg hover:bg-gray-50 disabled:opacity-40 transition-colors flex items-center gap-2 whitespace-nowrap"
          >
            {downloadLoading ? (
              <div className="w-4 h-4 border-2 border-gray-400 border-t-transparent rounded-full animate-spin" />
            ) : (
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" /></svg>
            )}
            Download Unlocked
          </button>
        </div>
      </div>

      {/* Footer */}
      <div className="px-6 pb-4">
        <button onClick={onCancel} className="text-xs text-gray-400 hover:text-gray-600 underline">
          ← Upload a different file
        </button>
      </div>
    </div>
  );
}

// ─── Shared Components ────────────────────────────────────────────────────────

function SummaryCard({ label, value, color }: { label: string; value: string; color: "green" | "red" | "blue" }) {
  const colorMap = { green: "text-emerald-600", red: "text-red-500", blue: "text-blue-600" };
  return (
    <div className="bg-white rounded-xl border border-gray-200 px-5 py-5">
      <p className="text-xs font-semibold text-gray-400 uppercase tracking-wide mb-1">{label}</p>
      <p className={`text-2xl font-bold ${colorMap[color]}`}>{value}</p>
    </div>
  );
}
