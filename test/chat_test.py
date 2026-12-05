import os
import sys

# 直接运行 `python test/chat_test.py` 时，把项目根目录加入模块搜索路径
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from my_models.chat_model import call_chat_model


if __name__ == "__main__":
    result = call_chat_model(
        messages=[
            {"role": "system", "content": "你是师大先生"},
            {"role": "user", "content": "你好"},
        ]
    )
    print("正文:", result["content"])
    print("思考过程:", result["reasoning_content"] or "（未开启或未返回）")
