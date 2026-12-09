"""Retrieve and optionally rerank passages for all knowledge-base callers."""

import re

from loguru import logger

from client_init import get_client
from config.config import COLLECTION_NAME
from my_models.embed_model import get_embedding
from process.reranking import rerank_documents


MILVUS_RECALL_LIMIT = 10
DEFAULT_TOP_K = 3

_SCHOOL_ALIASES = {
    "复旦": "复旦大学",
    "华师大": "华东师范大学",
    "华东师大": "华东师范大学",
    "交大": "上海交通大学",
    "上海交大": "上海交通大学",
    "上大": "上海大学",
    "上应大": "上海应用技术大学",
}
_FACULTY_INTRO = re.compile(
    r"(?:请)?(?:介绍|推荐)(?:一下)?(?:一位|一名|一个)(?:在)?"
    rf"(?P<school>[\u4e00-\u9fff]{{2,16}}?大学|{'|'.join(_SCHOOL_ALIASES)})"
    r"(?:的)?(?:从事|研究|教)?(?P<field>[\u4e00-\u9fff]{2,16}?)(?:的)?"
    r"(?:老师|教师|教授|学者)[。！？?!]?"
)


def _find_faculty_profiles(school: str, field: str) -> list[str]:
    school = _SCHOOL_ALIASES.get(school, school)
    rows = get_client().query(
        collection_name=COLLECTION_NAME,
        filter=f'text like "%{school}%" and text like "%{field}%"',
        output_fields=["text"],
        limit=MILVUS_RECALL_LIMIT,
    )
    profiles = {}
    for row in rows:
        text = row["text"]
        heading = text.split("\n", 1)[0]
        if heading.startswith("【") and heading.endswith("】") and field in heading:
            profiles[text] = school in heading
    return sorted(profiles, key=profiles.get, reverse=True)


def search(query: str, top_k: int | None = DEFAULT_TOP_K) -> list[str]:
    limit = DEFAULT_TOP_K if top_k is None else top_k
    logger.info("[Search] 查询: {}", query)
    match = _FACULTY_INTRO.fullmatch("".join(query.split()))
    if match:
        profiles = _find_faculty_profiles(**match.groupdict())
        if profiles:
            logger.info("[Search] 按学校和学科找到 {} 条人物资料", len(profiles))
            return profiles[:limit]

    embedding = get_embedding([query])[0]
    results = get_client().search(
        collection_name=COLLECTION_NAME,
        data=[embedding],
        output_fields=["text"],
        limit=MILVUS_RECALL_LIMIT,
        params={"metric_type": "COSINE", "params": {"nprobe": 10}},
    )
    hits = results[0]
    texts = [hit.entity.get("text") for hit in hits]
    candidates = list(dict.fromkeys(text for text in texts if text))
    logger.info("[Search] Milvus 召回 {} 条，去重后 {} 条", len(hits), len(candidates))
    return rerank_documents(query, candidates)[:limit]
