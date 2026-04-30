# LocalBank Parser — Requirements

## Core Principle
Absolute data privacy: PDF files are processed entirely in-memory and never written to disk.

## Backend (FastAPI — Python)

- **Endpoint:** `POST /api/analyze`
- **Input:** PDF file via multipart upload (`UploadFile`)
- **Processing:**
  - Read file bytes into memory using `io.BytesIO`
  - Extract tables with `pdfplumber`
  - Clean/structure data with `pandas`
  - Auto-detect columns: Date, Description, Debit, Credit, Balance
  - Categorize transactions by keyword matching on Description
- **Categories:** Food, Utilities, Salary, Transfer, Shopping, Other
- **Output JSON:**
  ```json
  {
    "total_income": 5000.00,
    "total_spend": 1200.00,
    "net_balance": 3800.00,
    "spending_by_category": { "Food": 300.00, "Shopping": 900.00 },
    "transactions": [...]
  }
  ```

## Frontend (Vite + React + TypeScript + Tailwind CSS)

- Drag-and-drop upload zone (also click-to-browse)
- Loading spinner while awaiting backend response
- 3 summary cards: Total Income, Total Spend, Net Balance
- Bar chart of spending by category (Recharts)
- Transaction table: Date, Description, Category, Debit, Credit, Balance
- Real-time search filter on Description column
- Modern minimal design: white/gray palette, subtle blue/green accents
