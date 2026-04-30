def build_ai_prompt(data: dict) -> str:
    transactions = data.get("transactions", [])
    total_income = data.get("total_income", 0)
    total_spend = data.get("total_spend", 0)
    net = data.get("net_balance", 0)
    by_cat = data.get("spending_by_category", {})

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

    other_descs = list({
        t["description"] for t in transactions
        if t.get("category") == "Other" and t.get("description")
    })[:40]
    other_block = "\n".join(f"  - {d[:80]}" for d in other_descs) or "  None"

    return f"""STATEMENT DATA:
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

Return ONLY valid JSON matching this exact structure:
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
    "<exact description from the uncategorized list>": "<Food|Shopping|Utilities|Transport|Healthcare|Investments|Entertainment|Salary|Transfer|Other>"
  }}
}}"""