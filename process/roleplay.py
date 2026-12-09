import re
from collections.abc import Callable

from loguru import logger
from pymilvus.exceptions import MilvusException
from requests import RequestException

from agents.persona_agent import NoPersonEvidence, PersonaAgent
from agents.persona_agent import RoleplayVoiceError as RoleplayVoiceError
from agents.web_search_tool import WebSearchSession, WebSearchUnavailable as WebResearchUnavailable
from my_models.chat_model import call_chat_json


_PERSONA_AGENT = PersonaAgent(mode="dialogue")


class PersonRequired(ValueError):
    pass


def _person_identity(query: str, history: list[dict]) -> tuple[str, str, str]:
    previous = history[-1].get("person", "") if history else ""
    data = call_chat_json(
        "先从最新问题中提取明确要模拟的公众人物姓名，逐字保留用户拼写。"
        "如果用户要求改变对话对象，返回新姓名；如果只是提及其他人，保留当前角色。"
        "最新问题用「你」「您」「他」追问或继续同一话题而未点名时，返回 current_person。"
        "只有姓名和当前角色都无法确定，或用户同时要求模拟多人时，才返回空姓名。"
        "cue 是用户明确给出的机构或领域身份线索，未提供则留空。focus 概括本轮检索主题。"
        "例一，问题「介绍曹锡华」，当前角色空，返回 "
        '{"name":"曹锡华","cue":"","focus":"生平简介"}。'
        "例二，问题「您有哪些代表著作」，当前角色曹锡华，返回 "
        '{"name":"曹锡华","cue":"","focus":"代表著作"}。'
        "只输出同结构的 JSON。不要回答问题或添加事实。",
        {"query": query, "current_person": previous, "history": history},
        180,
    )
    candidate = data.get("name")
    if isinstance(candidate, str):
        name = candidate.strip()
        in_query = name.casefold() in query.casefold()
        if 2 <= len(name) <= 60 and re.fullmatch(r"[\w .·’'-]+", name) and (in_query or name == previous):
            cue = data.get("cue")
            cue = cue.strip() if isinstance(cue, str) else ""
            user_text = [query, *(turn["query"] for turn in history if turn.get("person") == name)]
            if not (2 <= len(cue) <= 36 and name not in cue and any(cue in question for question in user_text) and "\n" not in cue):
                cue = ""
            focus = data.get("focus")
            focus = " ".join(focus.split())[:80] if isinstance(focus, str) else ""
            return name, cue, focus
    raise PersonRequired("请在问题里写出一位名师的姓名，例如「介绍曹锡华」。")


def matching_person_docs(person: str, docs: list[str]) -> list[str]:
    identity = person.casefold()
    return [doc for doc in docs if identity in doc[:360].casefold()]


def generate_roleplay(query: str, retrieve: Callable[..., list[str]], history: list[dict] | None = None) -> dict:
    if not query:
        raise PersonRequired("请输入一位名师的姓名。")
    history = history or []
    person, cue, focus = _person_identity(query, history)
    try:
        recalled = retrieve(" ".join(part for part in (person, cue, focus or query) if part), top_k=6)
    except (RuntimeError, ValueError, IndexError, MilvusException, RequestException) as error:
        logger.warning("名师简介召回失败：{}", type(error).__name__)
        recalled = []
    docs = matching_person_docs(person, recalled)[:3]
    web = WebSearchSession(person=person, cue=cue)
    if not docs and not web.available:
        raise WebResearchUnavailable("知识库未找到该名师。请配置 TAVILY_API_KEY 以启用联网搜索。")

    local_evidence = [{"id": f"库{i}", "text": doc[:3200]} for i, doc in enumerate(docs, 1)]
    same_person_history = [turn for turn in history if turn.get("person") == person]
    try:
        answer = _PERSONA_AGENT.respond(
            person,
            task="以这位名师的身份回答当前问题，并在需要时承接追问。",
            context={"question": query, "history": same_person_history, "local": local_evidence},
            web=web,
        )
    except NoPersonEvidence as error:
        if web.result.unavailable:
            raise WebResearchUnavailable("公开资料暂时无法访问，请检查网络或稍后重试。") from error
        raise

    if not docs and not web.result.sources:
        if web.result.unavailable:
            raise WebResearchUnavailable("公开资料暂时无法访问，请检查网络或稍后重试。")
        raise NoPersonEvidence(f"暂未找到「{person}」的相关资料。可以在姓名后补充机构或研究领域再试。")

    return {
        "person": person,
        "answer": answer,
        "docs": docs,
        "web_sources": web.links(),
        "web_unavailable": web.result.unavailable,
    }
