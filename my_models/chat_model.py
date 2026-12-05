import json
from typing import Dict, List, Optional

from loguru import logger
from openai import OpenAI

from config.config import *


_client: Optional[OpenAI] = None


def _get_client() -> OpenAI:
    """复用 OpenAI 兼容客户端（SiliconFlow 使用 OpenAI 协议）。"""
    global _client
    if not API_KEY:
        raise RuntimeError("请在 config/api-key.json 中填写 SILICONFLOW_API_KEY。")
    if _client is None:
        _client = OpenAI(
            base_url=BASE_URL,
            api_key=API_KEY,
            timeout=CHAT_TIMEOUT,
        )
    return _client


def call_chat_model(
    messages: List[Dict[str, str]],
    *,
    model: str = CHAT_MODEL,
    max_tokens: int = CHAT_MAX_TOKENS,
    enable_thinking: bool = ENABLE_THINKING,
    thinking_budget: int = THINKING_BUDGET,
    temperature: float = CHAT_TEMPERATURE,
    top_p: float = CHAT_TOP_P,
) -> Dict[str, str]:
    """调用 OpenAI 兼容的 chat completions 接口。

    返回 {"content": 正文, "reasoning_content": 思考过程}。
    provider 特有参数（enable_thinking / thinking_budget）通过 extra_body 传递。
    """
    try:
        response = _get_client().chat.completions.create(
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
        return {
            "content": content,
            "reasoning_content": str(reasoning).strip(),
        }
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


def _build_rag_messages(query: str, context: List[str], history: Optional[list[dict]] = None) -> List[Dict[str, str]]:
    doc_text = "\n".join(context)
    system_prompt = """你是 “师大先生”，一个检索增强生成（RAG）助手。
严格基于用户提供文档回答。
禁止引入外部信息。
回答格式简洁明了。
"""
    user_prompt = f"""
文档内容：
{doc_text}
用户问题：
{query}
请基于以上文档内容简洁回答：
"""
    if history:
        system_prompt += "先前对话用于理解追问。当轮事实依据以本轮召回的文档为准。"
        user_prompt = "先前对话（仅供理解追问）\n" + json.dumps(history, ensure_ascii=False) + "\n" + user_prompt
    return [
        {"role": "system", "content": system_prompt},
        {"role": "user", "content": user_prompt},
    ]


def chat_generate_with_reasoning(query: str, context: List[str], history: Optional[list[dict]] = None) -> Dict[str, str]:
    """RAG 问答，同时返回正文与模型思考过程。"""
    logger.info(f"[RAG] 发送提问: {query}")
    return call_chat_model(_build_rag_messages(query, context, history))


def chat_generate(query: str, context: List[str], history: Optional[list[dict]] = None) -> str:
    """RAG 问答（保持原有接口：只返回正文字符串）。"""
    return chat_generate_with_reasoning(query, context, history)["content"]
