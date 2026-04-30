# LocalBank Parser — Architecture

## Project Structure

```
Statement AI/
├── backend/
│   ├── venv/              # Python virtual environment
│   ├── main.py            # FastAPI app
│   └── requirements.txt
├── frontend/
│   ├── src/
│   │   ├── App.tsx        # Main dashboard (single page)
│   │   ├── main.tsx       # React entry point
│   │   └── index.css      # Tailwind import
│   ├── index.html
│   ├── vite.config.ts
│   └── package.json
└── docs/
    ├── requirements.md
    └── architecture.md
```

## Data Flow

```
User drops PDF
    → FormData POST to http://localhost:8000/api/analyze
    → FastAPI reads bytes into io.BytesIO (never touches disk)
    → pdfplumber extracts tables
    → pandas cleans rows
    → keyword categorizer tags each transaction
    → JSON response
    → React renders summary cards + bar chart + table
```

## Tech Stack

| Layer    | Tech                        |
|----------|-----------------------------|
| Backend  | Python 3.x, FastAPI, uvicorn |
| PDF      | pdfplumber                  |
| Data     | pandas                      |
| Frontend | Vite, React 19, TypeScript  |
| Styles   | Tailwind CSS v4             |
| Charts   | Recharts                    |

## Running Locally

**Backend:**
```bash
cd backend
source venv/bin/activate
uvicorn main:app --reload
# Runs on http://localhost:8000
```

**Frontend:**
```bash
cd frontend
npm run dev
# Runs on http://localhost:5173
```

## CORS
Backend allows `http://localhost:5173` (Vite dev server). Adjust in `main.py` for production.

## Column Detection
The backend uses flexible keyword matching on lowercase column names to support different bank PDF formats (e.g., "debit"/"withdrawal"/"dr", "description"/"narration"/"particulars").
