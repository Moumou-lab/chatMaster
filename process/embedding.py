"""Shared Markdown and text ingestion for the local knowledge base."""

import re
from collections.abc import Iterable
from dataclasses import dataclass
from pathlib import Path
from threading import Lock

from loguru import logger

from client_init import get_client
from config.config import COLLECTION_NAME
from my_models.embed_model import get_embedding


_INGEST_LOCK = Lock()


@dataclass(frozen=True)
class IngestResult:
    inserted: int
    skipped: int


def ingest_texts(texts: Iterable[str]) -> IngestResult:
    cleaned = [text.strip() for text in texts if text.strip()]
    if not cleaned:
        return IngestResult(inserted=0, skipped=0)

    # Keep the lookup and insert together so concurrent local requests cannot
    # see the same passage as missing before either request inserts it.
    with _INGEST_LOCK:
        client = get_client()
        missing = set(cleaned)
        rows = client.query_iterator(
            collection_name=COLLECTION_NAME,
            output_fields=["text"],
            batch_size=128,
            consistency_level="Strong",
        )
        try:
            while missing and (batch := rows.next()):
                for row in batch:
                    text = row.get("text")
                    if isinstance(text, str):
                        missing.discard(text.strip())
        finally:
            rows.close()

        pending = list(dict.fromkeys(text for text in cleaned if text in missing))
        if pending:
            embeddings = get_embedding(pending)
            if len(embeddings) != len(pending):
                raise RuntimeError("Embedding 返回的向量数量与待导入段落数量不一致")
            inserted = client.insert(
                collection_name=COLLECTION_NAME,
                data=[{"vector": embedding, "text": text} for text, embedding in zip(pending, embeddings)],
            )
            if inserted.get("insert_count") != len(pending):
                raise RuntimeError("Milvus 未确认全部新段落入库")
            client.flush(COLLECTION_NAME)

    result = IngestResult(inserted=len(pending), skipped=len(cleaned) - len(pending))
    logger.info("[Ingest] 新增 {} 条，跳过重复 {} 条", result.inserted, result.skipped)
    return result


def document_to_milvus(file_path: str, overlap_ratio: float = 0.0) -> IngestResult:
    logger.info("[Ingest] 读取 Markdown：{}", file_path)
    content = Path(file_path).read_text(encoding="utf-8")
    paragraphs = [part.strip() for part in re.split(r"\n{2,}", content) if part.strip()]
    chunks = []
    for index, paragraph in enumerate(paragraphs):
        chunks.append(paragraph)
        if overlap_ratio and index + 1 < len(paragraphs):
            # Preserve the previous split so existing imports still match.
            tail = paragraph.split()
            head = paragraphs[index + 1].split()
            chunks.append(" ".join(tail[-int(len(tail) * overlap_ratio):] + head[:int(len(head) * overlap_ratio)]))

    return ingest_texts(chunks)
