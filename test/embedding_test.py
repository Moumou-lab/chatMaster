import sys
from pathlib import Path

# 支持直接运行 python test/embedding_test.py。
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from my_models.embed_model import get_embedding


if __name__ == "__main__":
    embeddings = get_embedding(["Nihao"])
    if not embeddings or not embeddings[0]:
        raise SystemExit("Embedding 接口未返回向量。")
    print(f"向量维度：{len(embeddings[0])}")
