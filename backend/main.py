import logging
import traceback
from fastapi import FastAPI, File, Form, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, StreamingResponse
from dotenv import load_dotenv

from services.parser import parse_pdf_statement, remove_pdf_password
from services.ai import get_ai_insights

load_dotenv()

logging.basicConfig(level=logging.INFO, format="%(levelname)s: %(message)s")
logger = logging.getLogger(__name__)

app = FastAPI(title="LocalBank Parser")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173"],
    allow_methods=["*"],
    allow_headers=["*"],
)

@app.post("/api/analyze")
async def analyze(file: UploadFile = File(...), password: str = Form(default="")):
    content = await file.read()
    
    try:
        transactions = parse_pdf_statement(content, password)
    except ValueError as e:
        err = str(e)
        logger.error(f"Analysis ValueError: {err}")
        if err == "password_required":
            return JSONResponse(status_code=400, content={"error": "password_required", "message": "This PDF is password-protected."})
        elif err == "wrong_password":
            return JSONResponse(status_code=400, content={"error": "wrong_password", "message": "Incorrect password. Please try again."})
        else:
            return JSONResponse(status_code=400, content={"error": "parse_failed", "message": "Could not parse this PDF. Make sure it is a valid file."})
    except Exception as e:
        logger.error("Unexpected error during analysis:")
        logger.error(traceback.format_exc())
        return JSONResponse(status_code=500, content={"error": "server_error", "message": "An internal server error occurred."})

    if not transactions:
        logger.error("Parser returned an empty transaction list.")
        return JSONResponse(status_code=400, content={"error": "no_data", "message": "No transaction data found in this PDF."})

    valid_txns = [t for t in transactions if t["date"] or t["description"] or t["debit"] > 0 or t["credit"] > 0]
    
    total_income = round(sum(t["credit"] for t in valid_txns), 2)
    total_spend = round(sum(t["debit"] for t in valid_txns), 2)
    
    spending_by_category = {}
    for t in valid_txns:
        if t["debit"] > 0:
            spending_by_category[t["category"]] = round(spending_by_category.get(t["category"], 0) + t["debit"], 2)

    return {
        "total_income": total_income,
        "total_spend": total_spend,
        "net_balance": round(total_income - total_spend, 2),
        "spending_by_category": spending_by_category,
        "transactions": valid_txns,
    }

@app.post("/api/ai-insights")
async def ai_insights(data: dict):
    try:
        result = await get_ai_insights(data)
        return result
    except ValueError as e:
        logger.error(f"AI Insights ValueError: {str(e)}")
        return JSONResponse(status_code=503, content={"error": "no_key", "message": str(e)})
    except Exception as e:
        logger.error("Unexpected error during AI Insights:")
        logger.error(traceback.format_exc())
        return JSONResponse(status_code=500, content={"error": "ai_failed", "message": f"AI analysis failed: {e}"})

@app.post("/api/remove-password")
async def remove_password(file: UploadFile = File(...), password: str = Form(...)):
    content = await file.read()
    try:
        output = remove_pdf_password(content, password)
        original_name = file.filename or "document.pdf"
        unlocked_name = original_name.replace(".pdf", "_unlocked.pdf")
        return StreamingResponse(
            output,
            media_type="application/pdf",
            headers={"Content-Disposition": f'attachment; filename="{unlocked_name}"'},
        )
    except ValueError as e:
        logger.error(f"Remove Password ValueError: {str(e)}")
        if str(e) == "wrong_password":
            return JSONResponse(status_code=400, content={"error": "wrong_password", "message": "Incorrect password."})
        return JSONResponse(status_code=400, content={"error": "parse_failed", "message": "Could not process this PDF."})
    except Exception as e:
        logger.error("Unexpected error during password removal:")
        logger.error(traceback.format_exc())
        return JSONResponse(status_code=500, content={"error": "server_error", "message": "An internal server error occurred."})