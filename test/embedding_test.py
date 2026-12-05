import os

import requests

api_key = os.getenv("SILICONFLOW_API_KEY")
if not api_key:
    raise SystemExit("请先设置 SILICONFLOW_API_KEY 环境变量。")

url = "https://api.siliconflow.cn/v1/embeddings"

payload = {
    "model": "Qwen/Qwen3-Embedding-0.6B",
    "input": "Nihao",
    "encoding_format": "float"
}
headers = {
    "Authorization": f"Bearer {api_key}",
    "Content-Type": "application/json"
}

response = requests.post(url, json=payload, headers=headers)

print(response.json())
