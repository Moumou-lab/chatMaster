"""Request-scoped context for follow-up questions."""

from pydantic import BaseModel, Field

from my_models.chat_model import call_chat_json


MAX_CONTEXT_TURNS = 6


class ConversationTurn(BaseModel):
    query: str = Field(min_length=1, max_length=500)
    answer: str = Field(min_length=1, max_length=1800)
    person: str | None = Field(default=None, max_length=60)


def resolve_rag_query(query: str, history: list[dict]) -> str:
    if not history:
        return query

    data = call_chat_json(
        "把用户最新问题改成可独立检索的问题。用对话中的明确人名、著作或主题补全指代，"
        "保留新问题的约束，用户已换话题时保留原问题。"
        "先前回答只是对话线索，不是知识库事实，不要回答或增添事实。"
        '只返回 JSON 对象 {"query":"可独立理解的新问题"}。',
        {"history": history, "query": query},
        max_tokens=180,
    )
    resolved = data.get("query")
    if isinstance(resolved, str) and 0 < len(resolved.strip()) <= 500:
        return resolved.strip()
    return query
