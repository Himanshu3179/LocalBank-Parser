import io
import json
import os
import re

import openai
import pdfplumber
import pandas as pd
from dotenv import load_dotenv
from fastapi import FastAPI, File, Form, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, StreamingResponse
from pdfminer.pdfdocument import PDFPasswordIncorrect
from pdfplumber.utils.exceptions import PdfminerException
from pypdf import PdfReader, PdfWriter
from pypdf.errors import FileNotDecryptedError

load_dotenv()

app = FastAPI(title="LocalBank Parser")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173"],
    allow_methods=["*"],
    allow_headers=["*"],
)

AI_MODEL = os.getenv("AI_MODEL", "openai/gpt-4o-mini")

CATEGORY_KEYWORDS: dict[str, list[str]] = {
    "Food": [
        "mcdonald", "cafe", "restaurant", "pizza", "food", "kfc", "subway", "uber eats",
        "doordash", "coffee", "starbucks", "bakery", "grill", "diner", "burger",
        "zomato", "swiggy", "blinkit", "zepto", "bigbasket", "dunzo", "instamart",
        "domino", "haldiram", "biryani", "dhaba", "hotel", "canteen", "mess",
    ],
    "Utilities": [
        "electricity", "water", "gas", "internet", "phone", "utility", "power",
        "tata play", "tataplay", "airtel", "jio", "vodafone", "bsnl", "recharge",
        "electricity board", "bijli", "gurugram metro", "delhi metro", "metro rail",
        "telstra", "optus", "origin", "agl", "energy",
    ],
    "Salary": ["salary", "payroll", "wages", "direct credit", "neft cr", "employer"],
    "Transfer": ["transfer", "bpay", "eft", "osko", "remittance", "neft", "imps", "rtgs"],
    "Shopping": [
        "amazon", "ebay", "kmart", "target", "woolworths", "coles", "aldi", "bunnings",
        "ikea", "shopping", "store", "supermarket", "flipkart", "myntra", "ajio",
        "snapdeal", "meesho", "reliance", "dmart", "big bazaar",
    ],
    "Transport": [
        "ola", "uber", "rapido", "irctc", "railway", "petrol", "fuel", "cab",
        "metro", "bus pass", "toll",
    ],
}


def _upi_parts(description: str) -> dict[str, str]:
    """Extract structured parts from a UPI description string."""
    # Format: UPI/<ref>/<type>/<vpa>/<merchant_or_name>
    if not description.upper().startswith("UPI/"):
        return {}
    parts = description.split("/")
    return {
        "type": parts[2].upper() if len(parts) > 2 else "",    # P2M or P2V
        "vpa": parts[3].lower() if len(parts) > 3 else "",     # VPA (merchant@bank)
        "name": parts[-1].strip() if len(parts) >= 5 else "",  # Merchant / payee name
    }


def categorize(description: str) -> str:
    desc = description.lower()

    # For UPI transactions, use richer signals
    upi = _upi_parts(description)
    if upi:
        # Search across name + VPA (merchant handle often has brand name)
        search_text = f"{desc} {upi['name'].lower()} {upi['vpa']}"

        for category, keywords in CATEGORY_KEYWORDS.items():
            if any(kw in search_text for kw in keywords):
                return category

        # P2V = person-to-person payment (not a merchant) → Transfer
        if upi["type"] == "P2V":
            return "Transfer"

        return "Other"

    # Non-UPI: standard keyword scan
    for category, keywords in CATEGORY_KEYWORDS.items():
        if any(kw in desc for kw in keywords):
            return category
    return "Other"


def to_float(val: object) -> float:
    if val is None:
        return 0.0
    s = str(val).strip()
    # Strip Indian bank CR./DR. suffixes and currency symbols
    s = re.sub(r'\s*(CR\.?|DR\.?)\s*$', '', s, flags=re.IGNORECASE)
    s = s.replace(",", "").replace("$", "").replace("₹", "").strip()
    if s in ("", "-", "nan", "NAN"):
        return 0.0
    try:
        return float(s)
    except ValueError:
        return 0.0


# ── Date patterns: DD-Mon-YYYY | DD/MM/YYYY | DD/MM/YY | YYYY-MM-DD ──────────
_DATE_RE = re.compile(
    r'^(\d{2}-(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)-\d{4}'
    r'|\d{2}/\d{2}/\d{2,4}'
    r'|\d{4}-\d{2}-\d{2})',
    re.IGNORECASE,
)
_AMOUNT_RE = re.compile(r'[\d,]+\.\d{2}')
_SKIP_ROWS = re.compile(
    r'opening balance|closing balance|balance b/f|brought forward'
    r'|total|date particulars|^page|^sl\.?\s*no',
    re.IGNORECASE,
)


def parse_text_transactions(text: str) -> list[dict]:
    """
    Parse bank statement text line-by-line.

    Works for PNB and similar Indian bank formats where each transaction line is:
        DD-Mon-YYYY  <description>  [amount]  <balance>CR.

    Debit vs credit is inferred from the balance change (most reliable approach).
    """
    transactions: list[dict] = []
    lines = [ln.strip() for ln in text.replace("\r", "").split("\n") if ln.strip()]

    # Seed previous balance from "Opening Balance" line if present
    prev_balance: float | None = None
    for line in lines:
        m = re.search(r"Opening Balance\s+([\d,]+\.\d{2})", line, re.IGNORECASE)
        if m:
            prev_balance = float(m.group(1).replace(",", ""))
            break

    for line in lines:
        dm = _DATE_RE.match(line)
        if not dm:
            continue
        if _SKIP_ROWS.search(line):
            continue

        date = dm.group(1)
        rest = line[dm.end():].strip()

        # Last decimal number at end (with optional CR./DR.) = balance
        bal_m = re.search(
            r"([\d,]+\.\d{2})\s*(?:CR\.?|DR\.?)?\s*$", rest, re.IGNORECASE
        )
        if not bal_m:
            continue

        balance = float(bal_m.group(1).replace(",", ""))
        pre_bal = rest[: bal_m.start()].strip()

        # Second-to-last decimal number = transaction amount (for display)
        amt_matches = list(_AMOUNT_RE.finditer(pre_bal))
        if not amt_matches:
            continue

        last_amt = amt_matches[-1]
        description = pre_bal[: last_amt.start()].strip()

        # Drop 6+ digit cheque numbers left at the end of description
        description = re.sub(r"\s+\d{6,}\s*$", "", description).strip()
        description = " ".join(description.split())

        if not description or len(description) < 3:
            continue
        if _SKIP_ROWS.search(description):
            continue

        # Infer debit/credit from balance movement
        if prev_balance is not None:
            diff = round(balance - prev_balance, 2)
            debit = round(abs(diff), 2) if diff < -0.005 else 0.0
            credit = round(diff, 2) if diff > 0.005 else 0.0
        else:
            debit = float(last_amt.group().replace(",", ""))
            credit = 0.0

        prev_balance = balance

        transactions.append({
            "date": date,
            "description": description,
            "debit": debit,
            "credit": credit,
            "balance": balance,
            "category": categorize(description),
        })

    return transactions


def table_to_transactions(rows: list[list]) -> list[dict]:
    """Try extracting transactions from a pdfplumber table."""
    if len(rows) < 2:
        return []

    header = [str(c).strip() for c in rows[0]]
    df = pd.DataFrame(rows[1:], columns=header)
    df.columns = [c.lower() for c in df.columns]

    col: dict[str, str] = {}
    for c in df.columns:
        if "date" in c and "date" not in col:
            col["date"] = c
        elif any(k in c for k in ("desc", "narr", "particular", "detail")) and "description" not in col:
            col["description"] = c
        elif any(k in c for k in ("debit", "withdrawal", "dr")) and "debit" not in col:
            col["debit"] = c
        elif any(k in c for k in ("credit", "deposit", "cr")) and "credit" not in col:
            col["credit"] = c
        elif "balance" in c and "balance" not in col:
            col["balance"] = c

    transactions = []
    for _, row in df.iterrows():
        date = str(row.get(col.get("date", ""), ""))
        desc = str(row.get(col.get("description", ""), ""))
        debit = to_float(row.get(col.get("debit", ""), 0))
        credit = to_float(row.get(col.get("credit", ""), 0))
        balance = to_float(row.get(col.get("balance", ""), 0))
        transactions.append({
            "date": date, "description": desc,
            "debit": debit, "credit": credit, "balance": balance,
            "category": categorize(desc),
        })
    return transactions


def is_valid(transactions: list[dict]) -> bool:
    """Check if extracted transactions look real (dates + non-zero amounts)."""
    if len(transactions) < 2:
        return False
    has_amounts = any(t["debit"] > 0 or t["credit"] > 0 for t in transactions)
    has_dates = any(_DATE_RE.match(t.get("date", "")) for t in transactions)
    return has_amounts and has_dates


def build_ai_prompt(data: dict) -> str:
    transactions: list[dict] = data.get("transactions", [])
    total_income: float = data.get("total_income", 0)
    total_spend: float = data.get("total_spend", 0)
    net: float = data.get("net_balance", 0)
    by_cat: dict[str, float] = data.get("spending_by_category", {})

    dates = sorted([
        t["date"] for t in transactions
        if t.get("date") and t["date"] not in ("", "None", "nan")
    ])
    date_range = f"{dates[0]} to {dates[-1]}" if len(dates) >= 2 else (dates[0] if dates else "unknown period")

    savings_rate = (net / total_income * 100) if total_income > 0 else 0
    spend_ratio = (total_spend / total_income * 100) if total_income > 0 else 100

    cat_lines = "\n".join(
        f"  - {cat}: {amt:,.2f} ({amt / total_spend * 100:.1f}% of spending)"
        for cat, amt in sorted(by_cat.items(), key=lambda x: -x[1])
    ) or "  No spending data"

    top_debits = sorted([t for t in transactions if t.get("debit", 0) > 0], key=lambda x: -x["debit"])[:12]
    debit_lines = "\n".join(
        f"  {i+1}. [{t.get('date','')}] {str(t.get('description',''))[:55]:55s} {t['debit']:>12,.2f}  ({t.get('category','')})"
        for i, t in enumerate(top_debits)
    ) or "  No expense data"

    from collections import Counter
    desc_counts = Counter(t.get("description", "") for t in transactions if t.get("debit", 0) > 0)
    recurring = [(d, c) for d, c in desc_counts.most_common(6) if c >= 2 and d.strip()]
    recurring_lines = "\n".join(f"  - '{d[:50]}' appears {c}x" for d, c in recurring) or "  None detected"

    # Collect unique "Other" descriptions so AI can fix them
    other_descs = list({
        t["description"] for t in transactions
        if t.get("category") == "Other" and t.get("description")
    })[:40]  # cap to keep prompt size reasonable
    other_block = "\n".join(f"  - {d[:80]}" for d in other_descs) or "  None"

    return f"""You are an expert personal finance analyst. Analyze the bank statement data below and return ONLY a valid JSON object — no markdown, no explanation, no preamble.

STATEMENT DATA:
Period: {date_range}
Total Income:   {total_income:>15,.2f}
Total Spending: {total_spend:>15,.2f}
Net Balance:    {net:>15,.2f}  ({'surplus' if net >= 0 else 'DEFICIT'})
Savings Rate:   {savings_rate:.1f}%
Spend/Income:   {spend_ratio:.1f}%
Transactions:   {len(transactions)} total

SPENDING BY CATEGORY (initial keyword pass):
{cat_lines}

TOP 12 LARGEST EXPENSES:
{debit_lines}

RECURRING TRANSACTIONS:
{recurring_lines}

UNCATEGORIZED ("Other") TRANSACTIONS — please classify these:
{other_block}

Return ONLY this JSON (no markdown fences, no extra text):
{{
  "summary": "3-4 sentence narrative covering the financial picture with specific figures",
  "health_score": <integer 0-100>,
  "health_label": "Excellent|Good|Fair|Poor",
  "insights": [
    {{"type": "positive|warning|info", "title": "<max 7 words>", "body": "<specific detail with figures>"}}
  ],
  "top_spending_note": "One sentence on the biggest spending category",
  "recommendations": ["<specific actionable tip with figures>"],
  "smart_categories": {{
    "<exact description from the uncategorized list>": "<Food|Shopping|Utilities|Transport|Salary|Transfer|Entertainment|Healthcare|Other>"
  }}
}}

Scoring: 80-100=Excellent, 60-79=Good, 40-59=Fair, 0-39=Poor.
Provide 5 insights and 4 recommendations. Use actual numbers from the data.
For smart_categories: classify every description from the uncategorized list above. Use the full exact description as the key."""


@app.post("/api/analyze")
async def analyze(file: UploadFile = File(...), password: str = Form(default="")):
    content = await file.read()

    transactions: list[dict] = []

    try:
        with pdfplumber.open(io.BytesIO(content), password=password or None) as pdf:
            # ── Strategy 1: table extraction ──────────────────────────────────
            rows: list[list] = []
            for page in pdf.pages:
                for table in page.extract_tables():
                    rows.extend(table)

            if rows:
                transactions = table_to_transactions(rows)

            # ── Strategy 2: text extraction fallback ─────────────────────────
            if not is_valid(transactions):
                full_text = ""
                for page in pdf.pages:
                    full_text += (page.extract_text() or "") + "\n"
                transactions = parse_text_transactions(full_text)

    except PdfminerException as e:
        cause = e.__cause__ if e.__cause__ else (e.args[0] if e.args else None)
        if isinstance(cause, PDFPasswordIncorrect):
            if password:
                return JSONResponse(status_code=400, content={"error": "wrong_password", "message": "Incorrect password. Please try again."})
            return JSONResponse(status_code=400, content={"error": "password_required", "message": "This PDF is password-protected."})
        return JSONResponse(status_code=400, content={"error": "parse_failed", "message": "Could not parse this PDF. Make sure it is a valid file."})

    if not transactions:
        return JSONResponse(status_code=400, content={"error": "no_data", "message": "No transaction data found in this PDF."})

    # Filter junk rows (no date, no description, no amounts)
    transactions = [
        t for t in transactions
        if t["date"] or t["description"] or t["debit"] > 0 or t["credit"] > 0
    ]

    total_income = round(sum(t["credit"] for t in transactions), 2)
    total_spend = round(sum(t["debit"] for t in transactions), 2)

    spending_by_category: dict[str, float] = {}
    for t in transactions:
        if t["debit"] > 0:
            spending_by_category[t["category"]] = round(
                spending_by_category.get(t["category"], 0) + t["debit"], 2
            )

    return {
        "total_income": total_income,
        "total_spend": total_spend,
        "net_balance": round(total_income - total_spend, 2),
        "spending_by_category": spending_by_category,
        "transactions": transactions,
    }


@app.post("/api/ai-insights")
async def ai_insights(data: dict):
    api_key = os.getenv("OPEN_ROUTER_API_KEY", "")
    if not api_key:
        return JSONResponse(status_code=503, content={"error": "no_key", "message": "AI analysis is not configured."})

    try:
        client = openai.OpenAI(
            api_key=api_key,
            base_url="https://openrouter.ai/api/v1",
        )

        response = client.chat.completions.create(
            model=AI_MODEL,
            messages=[{"role": "user", "content": build_ai_prompt(data)}],
            max_tokens=1500,
            temperature=0.3,
        )

        raw = (response.choices[0].message.content or "").strip()

        # Strip <think>...</think> blocks (reasoning models like nemotron)
        raw = re.sub(r"<think>.*?</think>", "", raw, flags=re.DOTALL).strip()

        # Try direct JSON parse, then extract from markdown, then brute-force
        result: dict | None = None
        try:
            result = json.loads(raw)
        except json.JSONDecodeError:
            m = re.search(r"```(?:json)?\s*(\{.*?\})\s*```", raw, re.DOTALL)
            if m:
                result = json.loads(m.group(1))
            else:
                start, end = raw.find("{"), raw.rfind("}")
                if start != -1 and end != -1:
                    result = json.loads(raw[start:end + 1])

        if result is None:
            raise ValueError("No JSON found in AI response")

        result["model_used"] = AI_MODEL
        return result

    except Exception as e:
        return JSONResponse(status_code=500, content={"error": "ai_failed", "message": f"AI analysis failed: {e}"})


@app.post("/api/remove-password")
async def remove_password(file: UploadFile = File(...), password: str = Form(...)):
    content = await file.read()
    try:
        reader = PdfReader(io.BytesIO(content))
        if reader.is_encrypted:
            if not reader.decrypt(password):
                return JSONResponse(status_code=400, content={"error": "wrong_password", "message": "Incorrect password. Please try again."})

        writer = PdfWriter()
        for page in reader.pages:
            writer.add_page(page)

        output = io.BytesIO()
        writer.write(output)
        output.seek(0)

        original_name = file.filename or "document.pdf"
        unlocked_name = original_name.replace(".pdf", "_unlocked.pdf")

        return StreamingResponse(
            output,
            media_type="application/pdf",
            headers={"Content-Disposition": f'attachment; filename="{unlocked_name}"'},
        )
    except FileNotDecryptedError:
        return JSONResponse(status_code=400, content={"error": "wrong_password", "message": "Incorrect password. Please try again."})
    except Exception:
        return JSONResponse(status_code=400, content={"error": "parse_failed", "message": "Could not process this PDF."})
