# LocalBank Parser 🏦🔒

A privacy-first, blazing-fast bank statement analyzer.

LocalBank Parser allows you to upload your bank statement PDFs and instantly get a financial dashboard with income/spend summaries, category breakdowns, and AI-powered financial health insights.

**The main agenda:** Your financial data is highly sensitive. This tool is built to process your documents **entirely in memory**. Your PDFs are never saved to a disk, keeping your personal data completely secure while still leveraging the power of modern LLMs for analysis.

<img width="2742" height="1528" alt="image" src="https://github.com/user-attachments/assets/e2e41210-2620-4c4d-9d61-3335a1a5972b" />

<img width="1970" height="1778" alt="image" src="https://github.com/user-attachments/assets/970acb25-c5f3-4600-9c36-724150d3546e" />


---

## ✨ Features

- **Privacy-First Processing:** PDFs are read, parsed, and discarded in memory. Nothing is ever saved to the server's hard drive.
- **Intelligent PDF Parsing:** Uses Microsoft's `MarkItDown` to reliably extract complex transaction tables from PDFs. If the PDF lacks a clean table structure, it gracefully falls back to a highly-tuned raw text Regex parser.
- **Hybrid Categorization:** Uses a lightning-fast, local keyword dictionary to instantly categorize 80% of everyday transactions (Food, Transport, Utilities, etc.), keeping API costs and processing time near zero.
- **AI Financial Health Score:** Sends anonymized summaries and uncategorized edge-cases to an AI (via OpenRouter) to give you a personalized financial health score, key observations, and actionable recommendations.
- **Built-in Password Remover:** Bank statements are usually locked. Drop your locked PDF, enter the password, and instantly download a clean, unprotected copy—again, all processed locally in memory.
- **Indian Rupee (INR) & UPI Support:** Natively formats currency to INR and intelligently parses complex Indian UPI transaction descriptions.

---

## 🛠️ How It Works (Architecture)

1.  **Upload:** You drop a PDF into the React frontend.
2.  **Decrypt & Convert:** The FastAPI backend receives the file buffer. If it's encrypted, `PyPDF` decrypts it in memory. Microsoft's `MarkItDown` then converts the PDF into Markdown tables.
3.  **Parse & Clean:** `Pandas` reads the Markdown tables. The app cleans the data, calculates the running balance, and assigns categories using a local keyword engine.
4.  **AI Insights (Optional):** The parsed, anonymized summary is sent to OpenRouter (using OpenAI SDK format) where an LLM generates a strict JSON response containing financial insights and smart re-labeling for missed categories.
5.  **Visualize:** The frontend renders a beautiful Recharts dashboard with your total spend, income, category breakdown, and a searchable transaction table.

---

## 💻 Tech Stack

**Frontend:**

- React (TypeScript)
- Vite
- TailwindCSS (Styling)
- Recharts (Data Visualization)

**Backend:**

- Python 3.10+
- FastAPI & Uvicorn
- Microsoft MarkItDown (PDF to Markdown conversion)
- Pandas (Data manipulation)
- PyPDF (Password decryption)
- OpenAI Python SDK (For OpenRouter API integration)

---

## 🚀 Getting Started

### Prerequisites

- Node.js (v18+)
- Python (3.10+)
- An API key from [OpenRouter](https://openrouter.ai/)

### 1. Clone the repository

```bash
git clone https://github.com/yourusername/LocalBank-Parser.git
cd LocalBank-Parser
```

### 2. Backend Setup

Navigate to the backend directory, set up your virtual environment, and install dependencies:

```bash
cd backend
python -m venv venv
source venv/bin/activate  # On Windows use: venv\Scripts\activate
pip install -r requirements.txt
```

Create a `.env` file in the backend directory:

```
OPEN_ROUTER_API_KEY=your_openrouter_api_key_here
AI_MODEL=openai/gpt-4o-mini  # Or any other model supported by OpenRouter
```

Start the backend server:

```bash
uvicorn main:app --reload
```

The backend will run on `http://127.0.0.1:8000`

### 3. Frontend Setup

Open a new terminal window, navigate to the frontend directory, and start the development server:

```bash
cd frontend
npm install
npm run dev
```

The frontend will run on `http://localhost:5173`

---

## 🛡️ Security & Privacy Notice

- **File Storage:** The backend uses `UploadFile.read()` to keep the file in memory (`io.BytesIO`). No `open(file, 'wb')` operations are used.
- **AI Data Sharing:** The AI integration only sends aggregate data (Total Spend, Income) and the text descriptions of the top 12 transactions + uncategorized transactions. It does not send your name, account number, or bank details to the AI.

---

## 🤝 Contributing

Contributions, issues, and feature requests are welcome! Feel free to check the issues page if you want to contribute.

---

## 📄 License

This project is open-source and available under the MIT License.
