"""Retrieve public sources for one roleplay request."""

import re
from concurrent.futures import ThreadPoolExecutor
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


def _tavily_search(person: str, query: str, api_key: str) -> list[WebSource]:
    client = TavilyClient(api_key=api_key)
    response = client.search(
        query=query,
        search_depth="advanced",
        include_favicon=True,
        include_usage=True,
        max_results=4,
        timeout=25,
    )
    sources = []
    for result in response.get("results", []):
        url = result.get("url", "")
        title = _plain_text(result.get("title") or "")
        excerpt = _plain_text(result.get("content") or "")
        if _https_url(url) and excerpt and person.casefold() in f"{title} {excerpt}".casefold():
            sources.append(WebSource(title or url, url, excerpt[:1200]))
    return sources


def _search_topic(person: str, query: str) -> list[WebSource] | None:
    if not TAVILY_API_KEY:
        return None
    try:
        return _tavily_search(person, query, TAVILY_API_KEY)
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
    return None


def research_person(person: str, queries: list[str]) -> WebResearch:
    if not TAVILY_API_KEY:
        logger.warning("config/api-key.json 中未配置 TAVILY_API_KEY")
    with ThreadPoolExecutor(max_workers=3) as pool:
        topics = [pool.submit(_search_topic, person, query) for query in queries]
        grouped_sources = [topic.result() for topic in topics]

    # Interleave the topics so that one productive search does not crowd out the others.
    unique = {}
    for index in range(4):
        for group in grouped_sources:
            if group and index < len(group):
                source = group[index]
                previous = unique.get(source.url)
                if previous is None or len(source.excerpt) > len(previous.excerpt):
                    unique[source.url] = source

    return WebResearch(
        sources=list(unique.values())[:8],
        unavailable=all(group is None for group in grouped_sources),
    )
