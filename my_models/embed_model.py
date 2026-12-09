import requests
from typing import List
from loguru import logger

from config.config import API_KEY, EMBEDDING_API_URL




# ==== 嵌入生成 ====
def get_embedding(texts: List[str]) -> List[List[float]]:
    """
    批量生成嵌入向量。texts 是字符串列表。
    """
    if not API_KEY:
        raise RuntimeError("请在 config/api-key.json 中填写 SILICONFLOW_API_KEY。")
    logger.info(f"[Embedding] 批量生成嵌入，数量: {len(texts)}")
    headers = {
        "Authorization": f"Bearer {API_KEY}",
        "Content-Type": "application/json"
    }
    payload = {
        "model": "Qwen/Qwen3-Embedding-0.6B",
        "input": texts,
        "encoding_format": "float"
    }
    resp = requests.post(EMBEDDING_API_URL, headers=headers, json=payload, timeout=60)
    resp.raise_for_status()
    payload = resp.json()
    items = payload.get("data") if isinstance(payload, dict) else None
    if not isinstance(items, list) or len(items) != len(texts):
        raise RuntimeError("Embedding 返回的向量数量与输入数量不一致。")
    embeddings = []
    for item in items:
        vector = item.get("embedding") if isinstance(item, dict) else None
        if not isinstance(vector, list) or not vector:
            raise RuntimeError("Embedding 返回了空向量或无效向量。")
        embeddings.append(vector)
    logger.success(f"[Embedding] 返回嵌入向量数量: {len(embeddings)}")
    return embeddings
