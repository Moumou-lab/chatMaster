"""Retrieve and optionally rerank passages for all knowledge-base callers."""

from loguru import logger

from client_init import get_client
from config.config import COLLECTION_NAME
from my_models.embed_model import get_embedding
from process.reranking import rerank_documents


MILVUS_RECALL_LIMIT = 10
DEFAULT_TOP_K = 3


def search(query: str, top_k: int | None = DEFAULT_TOP_K) -> list[str]:
    limit = DEFAULT_TOP_K if top_k is None else top_k
    logger.info("[Search] 查询: {}", query)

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
