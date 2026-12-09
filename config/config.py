import json
import os
from pathlib import Path


# ==== Milvus 配置 ====
# 可用环境变量覆盖：RAG_DB_FILE, RAG_COLLECTION_NAME, RAG_EMBEDDING_DIM
DEFAULT_DB_FILE = "./data/vectors/rag_local.db"
DB_FILE = os.getenv("RAG_DB_FILE", DEFAULT_DB_FILE)
COLLECTION_NAME = os.getenv("RAG_COLLECTION_NAME", "rag_documents")
# 注意：请确保该维度与实际嵌入模型一致
DIMENSION = int(os.getenv("RAG_EMBEDDING_DIM", "1024"))


# ==== API 配置 ====
EMBEDDING_API_URL = os.getenv(
    "RAG_EMBEDDING_API_URL", "https://api.siliconflow.cn/v1/embeddings"
)

# ==== OpenAI 兼容接口配置 ====
# OpenAI SDK 只需要 base_url（到 /v1/ 即可），SDK 会自动拼 /chat/completions
BASE_URL = os.getenv("RAG_BASE_URL", "https://api.siliconflow.cn/v1/")
CHAT_MODEL = os.getenv("RAG_CHAT_MODEL", "XingChenAGI/Xing4.1-Preview")
CHAT_MAX_TOKENS = int(os.getenv("RAG_CHAT_MAX_TOKENS", "512"))
ENABLE_THINKING = os.getenv("RAG_ENABLE_THINKING", "false").lower() in {
    "1", "true", "yes", "on"
}
THINKING_BUDGET = int(os.getenv("RAG_THINKING_BUDGET", "1024"))
CHAT_TEMPERATURE = float(os.getenv("RAG_TEMPERATURE", "0.7"))
CHAT_TOP_P = float(os.getenv("RAG_TOP_P", "0.8"))
CHAT_TIMEOUT = float(os.getenv("RAG_CHAT_TIMEOUT", "60"))

# ==== 本地 API 密钥 ====
API_KEY_FILE = Path(__file__).with_name("api-key.json")
_api_keys = json.loads(API_KEY_FILE.read_text(encoding="utf-8"))
API_KEY = _api_keys["SILICONFLOW_API_KEY"]
TAVILY_API_KEY = _api_keys["TAVILY_API_KEY"]
JEVMODEL_API_KEY = _api_keys["JEVMODEL_API_KEY"]

JEV_MIN_RELEVANCE = float(os.getenv("RAG_JEV_MIN_RELEVANCE", "0.5"))
if not 0 <= JEV_MIN_RELEVANCE <= 1:
    raise ValueError("RAG_JEV_MIN_RELEVANCE 必须在 0 和 1 之间")
