import json
from typing import Any

from loguru import logger
from openai import OpenAI

from config.config import *


if API_KEY:
    _client = OpenAI(
        base_url=BASE_URL,
        api_key=API_KEY,
        timeout=CHAT_TIMEOUT,
    )
else:
    _client = None


def call_chat_model(
    messages: list[dict[str, Any]],
    *,
    model: str = CHAT_MODEL,
    max_tokens: int = CHAT_MAX_TOKENS,
    enable_thinking: bool = ENABLE_THINKING,
    thinking_budget: int = THINKING_BUDGET,
    temperature: float = CHAT_TEMPERATURE,
    top_p: float = CHAT_TOP_P,
    tools: list[dict] | None = None,
) -> dict:
    """调用 OpenAI 兼容的 chat completions 接口。

    返回 {"content": 正文, "reasoning_content": 思考过程}。
    provider 特有参数（enable_thinking / thinking_budget）通过 extra_body 传递。
    """
    try:
        if _client is None:
            raise RuntimeError("请在 config/api-key.json 中填写 SILICONFLOW_API_KEY。")
        tool_options = {"tools": tools, "tool_choice": "auto"} if tools else {}
        response = _client.chat.completions.create(
            model=model,
            messages=messages,
            stream=False,
            max_tokens=max_tokens,
            temperature=temperature,
            top_p=top_p,
            extra_body={
                "enable_thinking": enable_thinking,
                "thinking_budget": thinking_budget,
            },
            **tool_options,
        )
        message = response.choices[0].message
        content = (message.content or "").strip()

        # SiliconFlow 的思考模型会额外返回 reasoning_content；
        # 标准 OpenAI 响应没有该字段，做兼容兜底。
        reasoning = getattr(message, "reasoning_content", None) or ""
        if not reasoning:
            reasoning = (getattr(message, "model_extra", None) or {}).get(
                "reasoning_content", ""
            ) or ""

        logger.success(f"[Chat] 调用成功，模型: {model}")
        result = {
            "content": content,
            "reasoning_content": str(reasoning).strip(),
        }
        if tools and message.tool_calls:
            result["tool_calls"] = [call.model_dump(exclude_none=True) for call in message.tool_calls]
        return result
    except Exception as e:
        logger.error(f"[Chat] 大模型调用失败: {e}")
        raise RuntimeError(f"大模型调用失败: {e}") from e


def call_chat_json(system: str, user: dict, max_tokens: int) -> dict:
    result = call_chat_model(
        [
            {"role": "system", "content": system},
            {"role": "user", "content": json.dumps(user, ensure_ascii=False)},
        ],
        temperature=0,
        enable_thinking=False,
        max_tokens=max_tokens,
    )
    text = result["content"].strip()
    if text.startswith("```") and text.endswith("```"):
        text = text.split("\n", 1)[-1].removesuffix("```").strip()
    try:
        data = json.loads(text)
    except json.JSONDecodeError:
        return {}
    return data if isinstance(data, dict) else {}
