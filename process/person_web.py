"""Search public sources through Tavily."""

import re
from dataclasses import dataclass, field
from html import unescape
from urllib.parse import urlsplit

import requests
from loguru import logger
from tavily import TavilyClient
from tavily.errors import (
    BadRequestError,
    ForbiddenError,
    InvalidAPIKeyError,
    TimeoutError as TavilyTimeoutError,
    UsageLimitExceededError,
)

from config.config import TAVILY_API_KEY


@dataclass(frozen=True)
class WebSource:
    title: str
    url: str
    excerpt: str


@dataclass
class WebResearch:
    sources: list[WebSource] = field(default_factory=list)
    unavailable: bool = False


def _plain_text(value: str) -> str:
    return " ".join(unescape(re.sub(r"<[^>]*>", "", value)).split())


def _https_url(url: str) -> bool:
    try:
        parsed = urlsplit(url)
        return parsed.scheme == "https" and bool(parsed.hostname) and not parsed.username
    except ValueError:
        return False


def _tavily_search(query: str, person: str, api_key: str) -> list[WebSource]:
    client = TavilyClient(api_key=api_key)
    response = client.search(
        query=query,
        search_depth="basic",
        auto_parameters=False,
        max_results=4,
        timeout=25,
    )
    sources = []
    seen = set()
    for result in response.get("results", []):
        url = result.get("url", "")
        title = _plain_text(result.get("title") or "")
        excerpt = _plain_text(result.get("content") or "")
        if _https_url(url) and url not in seen and excerpt and person.casefold() in f"{title} {excerpt}".casefold():
            sources.append(WebSource(title or url, url, excerpt[:1200]))
            seen.add(url)
    return sources


def web_search(query: str, *, person: str = "") -> WebResearch:
    if not TAVILY_API_KEY:
        return WebResearch(unavailable=True)
    try:
        return WebResearch(sources=_tavily_search(query, person, TAVILY_API_KEY))
    except requests.HTTPError as error:
        status = error.response.status_code if error.response is not None else "未知"
        logger.warning("Tavily 网页搜索失败，HTTP {}", status)
    except (
        BadRequestError,
        ForbiddenError,
        InvalidAPIKeyError,
        TavilyTimeoutError,
        UsageLimitExceededError,
        requests.RequestException,
        ValueError,
    ) as error:
        logger.warning("Tavily 网页搜索失败：{}", type(error).__name__)
    return WebResearch(unavailable=True)
