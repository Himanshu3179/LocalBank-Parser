import os
import json
import re
import logging
import traceback
import openai
from utils.prompts import build_ai_prompt

logger = logging.getLogger(__name__)
AI_MODEL = os.getenv("AI_MODEL", "openai/gpt-4o-mini")

async def get_ai_insights(data: dict) -> dict:
    api_key = os.getenv("OPEN_ROUTER_API_KEY", "")
    if not api_key:
        raise ValueError("AI analysis is not configured. Missing API Key.")

    client = openai.OpenAI(
        api_key=api_key,
        base_url="https://openrouter.ai/api/v1",
    )

    try:
        response = client.chat.completions.create(
            model=AI_MODEL,
            messages=[
                {"role": "system", "content": "You are a financial analyst. You must output ONLY valid JSON matching the requested schema. Do not include markdown formatting, code blocks, or explanations."},
                {"role": "user", "content": build_ai_prompt(data)}
            ],
            # Removed response_format={"type": "json_object"} to support all free/open-source models
            max_tokens=1500,
            temperature=0.1,
        )

        content = response.choices[0].message.content
        
        if not content:
            raise ValueError(f"The AI model ({AI_MODEL}) returned an empty response. It might be overloaded or incompatible.")

        raw = content.strip()
        
        # Strip markdown fences just in case the model ignored the system prompt
        raw = re.sub(r"^```(?:json)?", "", raw).strip()
        raw = re.sub(r"```$", "", raw).strip()

        result = json.loads(raw)
        result["model_used"] = AI_MODEL
        return result

    except json.JSONDecodeError:
        logger.error(f"Failed to parse AI response as JSON. Raw output:\n{raw}")
        raise ValueError("The AI model did not return valid JSON.")
    except Exception as e:
        logger.error(traceback.format_exc())
        raise ValueError(str(e))