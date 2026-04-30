import io
import re
import logging
import traceback
import pandas as pd
from io import StringIO
from markitdown import MarkItDown
from pypdf import PdfReader, PdfWriter
from pypdf.errors import FileNotDecryptedError

logger = logging.getLogger(__name__)

md = MarkItDown(enable_plugins=False)

_DATE_RE = re.compile(r'^(\d{2}-(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)-\d{4}|\d{2}/\d{2}/\d{2,4}|\d{4}-\d{2}-\d{2})', re.IGNORECASE)
_AMOUNT_RE = re.compile(r'[\d,]+\.\d{2}')
_SKIP_ROWS = re.compile(r'opening balance|closing balance|balance b/f|brought forward|total|date particulars|^page|^sl\.?\s*no', re.IGNORECASE)

CATEGORY_KEYWORDS: dict[str, list[str]] = {
    "Food": ["mcdonald", "cafe", "restaurant", "pizza", "food", "kfc", "subway", "uber eats", "doordash", "coffee", "starbucks", "bakery", "grill", "diner", "burger", "zomato", "swiggy", "blinkit", "zepto", "bigbasket", "dunzo", "instamart", "domino", "haldiram", "biryani", "dhaba", "hotel", "canteen", "mess"],
    "Utilities": ["electricity", "water", "gas", "internet", "phone", "utility", "power", "tata play", "tataplay", "airtel", "jio", "vodafone", "bsnl", "recharge", "electricity board", "bijli", "gurugram metro", "delhi metro", "metro rail", "telstra", "optus", "origin", "agl", "energy", "broadband"],
    "Healthcare": ["hospital", "clinic", "pharmacy", "med ", "medical", "apollo", "netmeds", "1mg", "pharmeasy", "doctor", "health", "care", "diagnostics"],
    "Investments": ["zerodha", "groww", "upstox", "mutual fund", "sip", "lic", "insurance", "investment", "fixed deposit", "fd", "rd", "angelone"],
    "Entertainment": ["movie", "cinema", "netflix", "prime", "hotstar", "spotify", "bookmyshow", "pvr", "inox", "youtube"],
    "Salary": ["salary", "payroll", "wages", "direct credit", "neft cr", "employer"],
    "Transfer": ["transfer", "bpay", "eft", "osko", "remittance", "neft", "imps", "rtgs", "cash withdrawal", "atm"],
    "Shopping": ["amazon", "ebay", "kmart", "target", "woolworths", "coles", "aldi", "bunnings", "ikea", "shopping", "store", "supermarket", "flipkart", "myntra", "ajio", "snapdeal", "meesho", "reliance", "dmart", "big bazaar", "zara", "h&m", "lifestyle", "pantaloons"],
    "Transport": ["ola", "uber", "rapido", "irctc", "railway", "petrol", "fuel", "cab", "metro", "bus pass", "toll", "flight", "makemytrip", "goibibo", "yatra", "indigo"],
}

def _upi_parts(description: str) -> dict[str, str]:
    if not description.upper().startswith("UPI/"): return {}
    parts = description.split("/")
    return {
        "type": parts[2].upper() if len(parts) > 2 else "",
        "vpa": parts[3].lower() if len(parts) > 3 else "",
        "name": parts[-1].strip() if len(parts) >= 5 else "",
    }

def categorize(description: str) -> str:
    desc = description.lower()
    upi = _upi_parts(description)
    if upi:
        search_text = f"{desc} {upi['name'].lower()} {upi['vpa']}"
        for category, keywords in CATEGORY_KEYWORDS.items():
            if any(kw in search_text for kw in keywords): return category
        if upi["type"] == "P2V": return "Transfer"
        return "Other"

    for category, keywords in CATEGORY_KEYWORDS.items():
        if any(kw in desc for kw in keywords): return category
    return "Other"

def to_float(val: object) -> float:
    if val is None: return 0.0
    s = str(val).strip()
    s = re.sub(r'\s*(CR\.?|DR\.?)\s*$', '', s, flags=re.IGNORECASE)
    s = s.replace(",", "").replace("$", "").replace("₹", "").strip()
    if s in ("", "-", "nan", "NAN"): return 0.0
    try: return float(s)
    except ValueError: return 0.0

def parse_text_transactions(text: str) -> list[dict]:
    transactions = []
    lines = [ln.strip() for ln in text.replace("\r", "").split("\n") if ln.strip()]
    prev_balance = None
    
    for line in lines:
        m = re.search(r"Opening Balance\s+([\d,]+\.\d{2})", line, re.IGNORECASE)
        if m:
            prev_balance = float(m.group(1).replace(",", ""))
            break

    for line in lines:
        dm = _DATE_RE.match(line)
        if not dm or _SKIP_ROWS.search(line):
            continue
        date = dm.group(1)
        rest = line[dm.end():].strip()
        bal_m = re.search(r"([\d,]+\.\d{2})\s*(?:CR\.?|DR\.?)?\s*$", rest, re.IGNORECASE)
        if not bal_m:
            continue
        balance = float(bal_m.group(1).replace(",", ""))
        pre_bal = rest[: bal_m.start()].strip()
        amt_matches = list(_AMOUNT_RE.finditer(pre_bal))
        if not amt_matches:
            continue
        last_amt = amt_matches[-1]
        description = pre_bal[: last_amt.start()].strip()
        description = re.sub(r"\s+\d{6,}\s*$", "", description).strip()
        description = " ".join(description.split())
        
        if not description or len(description) < 3 or _SKIP_ROWS.search(description):
            continue
            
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

def parse_pdf_statement(content: bytes, password: str = "") -> list[dict]:
    reader = PdfReader(io.BytesIO(content))
    if reader.is_encrypted:
        if not password: raise ValueError("password_required")
        if not reader.decrypt(password): raise ValueError("wrong_password")
        
        writer = PdfWriter()
        for page in reader.pages: writer.add_page(page)
        decrypted_stream = io.BytesIO()
        writer.write(decrypted_stream)
        decrypted_stream.seek(0)
        pdf_stream = decrypted_stream
    else:
        pdf_stream = io.BytesIO(content)

    try:
        result = md.convert_stream(pdf_stream, file_extension=".pdf")
        markdown_text = result.text_content
    except Exception as e:
        logger.error("MarkItDown extraction failed:")
        logger.error(traceback.format_exc())
        raise ValueError("parse_failed")

    transactions = []
    lines = markdown_text.split('\n')
    table_lines = [line for line in lines if line.strip().startswith('|')]
    
    if table_lines:
        table_text = '\n'.join(table_lines)
        try:
            df = pd.read_csv(StringIO(table_text), sep='|', skipinitialspace=True)
            df = df.dropna(axis=1, how='all')
            df.columns = df.columns.str.strip().str.lower()
            
            col = {}
            for c in df.columns:
                if "date" in c and "date" not in col: col["date"] = c
                elif any(k in c for k in ("desc", "narr", "particular", "detail")) and "description" not in col: col["description"] = c
                elif any(k in c for k in ("debit", "withdrawal", "dr")) and "debit" not in col: col["debit"] = c
                elif any(k in c for k in ("credit", "deposit", "cr")) and "credit" not in col: col["credit"] = c
                elif "balance" in c and "balance" not in col: col["balance"] = c

            for _, row in df.iterrows():
                date = str(row.get(col.get("date", ""), "")).strip()
                if '---' in date or not date: continue 
                
                desc = str(row.get(col.get("description", ""), "")).strip()
                debit = to_float(row.get(col.get("debit", ""), 0))
                credit = to_float(row.get(col.get("credit", ""), 0))
                balance = to_float(row.get(col.get("balance", ""), 0))
                
                if not date and not desc and debit == 0 and credit == 0: continue
                    
                transactions.append({
                    "date": date, "description": desc,
                    "debit": debit, "credit": credit, "balance": balance,
                    "category": categorize(desc)
                })
        except Exception as e:
            logger.error("Pandas DataFrame parsing failed:")
            logger.error(traceback.format_exc())
            
    if not transactions:
        logger.info("Falling back to raw text regex parsing.")
        try:
            # 1. Reset the PDF stream to the beginning
            pdf_stream.seek(0)
            
            # 2. Use PyPDF to extract pure, unformatted text
            fallback_reader = PdfReader(pdf_stream)
            raw_text = ""
            for page in fallback_reader.pages:
                extracted = page.extract_text()
                if extracted:
                    raw_text += extracted + "\n"
            
            # 3. Feed the pure text to your regex parser!
            transactions = parse_text_transactions(raw_text)
            
        except Exception as e:
            logger.error("Text regex parsing failed:")
            logger.error(traceback.format_exc())

    return transactions

def remove_pdf_password(content: bytes, password: str) -> io.BytesIO:
    try:
        reader = PdfReader(io.BytesIO(content))
        if reader.is_encrypted:
            if not reader.decrypt(password): raise ValueError("wrong_password")
        writer = PdfWriter()
        for page in reader.pages: writer.add_page(page)
        output = io.BytesIO()
        writer.write(output)
        output.seek(0)
        return output
    except FileNotDecryptedError:
        raise ValueError("wrong_password")
    except Exception as e:
        logger.error("Remove password PDF writer failed:")
        logger.error(traceback.format_exc())
        raise ValueError("parse_failed")