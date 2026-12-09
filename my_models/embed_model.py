from loguru import logger
from openai import APIError, OpenAI

from config.config import API_KEY, EMBEDDING_API_URL


_client = OpenAI(
    api_key=API_KEY,
    base_url=EMBEDDING_API_URL,
    timeout=60.0,
    max_retries=0,
) if API_KEY else None


def get_embedding(texts: list[str]) -> list[list[float]]:
    """批量生成嵌入向量。"""
    if _client is None:
        raise RuntimeError("请在 config/api-key.json 中填写 SILICONFLOW_API_KEY。")

    logger.info(f"[Embedding] 批量生成嵌入，数量: {len(texts)}")
    try:
        # Use the configured endpoint verbatim, including custom gateway paths.
        payload = _client.post(
            EMBEDDING_API_URL,
            cast_to=object,
            body={
                "model": "Qwen/Qwen3-Embedding-0.6B",
                "input": texts,
                "encoding_format": "float",
            },
        )
    except (APIError, ValueError) as error:
        logger.warning("[Embedding] 服务调用失败：{}", type(error).__name__)
        raise RuntimeError("Embedding 服务调用失败。") from error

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
