import json
import os
import re
import sys
from contextlib import closing
from dataclasses import asdict
from pathlib import Path
from typing import List, Literal, Optional
from loguru import logger
from fastapi import FastAPI, HTTPException
from fastapi.responses import RedirectResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field
from pymilvus.exceptions import MilvusException
from requests import RequestException

from config.config import *
from client_init import milvus_client_init
from my_models.chat_model import chat_generate
from my_models.embed_model import get_embedding
from process.conversation import MAX_CONTEXT_TURNS, ConversationTurn, resolve_rag_query
from process.roleplay import (
    NoPersonEvidence,
    PersonRequired,
    RoleplayVoiceError,
    WebResearchUnavailable,
    generate_roleplay,
)
from process.roundtable import (
    DEFAULT_ROUNDS,
    MAX_PARTICIPANTS,
    MAX_ROUNDS,
    MIN_PARTICIPANTS,
    CompletedRound,
    RoundtableResult,
    RoundtableSources,
    generate_roundtable,
    iter_roundtable,
    valid_participant_name,
)
from process.roundtable_setup import RoundtablePlan, prepare_roundtable
from process.searching import DEFAULT_TOP_K, MILVUS_RECALL_LIMIT, search

# ==== 初始化 Milvus Lite ====
# logger.add(sink=sys.stderr, level="INFO", format="{time} | {level} | {message}")
logger.info("初始化 Milvus 客户端...")
client = milvus_client_init()
if not JEVMODEL_API_KEY:
    logger.info("[Jev] 未配置 JEVMODEL_API_KEY，使用 Milvus 原排序")

def _unique_preserve(seq: List[str]) -> List[str]:
    seen = set()
    out = []
    for s in seq:
        if s not in seen:
            seen.add(s)
            out.append(s)
    return out


# ==== 文本数据上传至向量数据库中（按大段落切分） ====
def document_to_milvus(file_path: str, overlap_ratio: float = 0.0):
    logger.info(f"[LoadFile-Para] 加载文件: {file_path}")
    if not os.path.exists(file_path):
        raise FileNotFoundError(f"文件不存在: {file_path}")
    with open(file_path, "r", encoding="utf-8") as f:
        content = f.read()

    # 正则匹配, 两个段落以上则划分
    raw_paras = [p.strip() for p in re.split(r"\n{2,}", content) if p.strip()]
    logger.info(f"[LoadFile-Para] 原始段落数: {len(raw_paras)}")

    chunks: List[str] = []
    for i, para in enumerate(raw_paras):
        chunks.append(para)
        # 可选 overlap：后一段前部 + 前一段尾部
        if overlap_ratio and i + 1 < len(raw_paras):
            next_para = raw_paras[i + 1]
            tail = para.split()[-int(len(para.split()) * overlap_ratio):]
            head = next_para.split()[:int(len(next_para.split()) * overlap_ratio)]
            overlap_text = " ".join(tail + head)
            chunks.append(overlap_text)

    # 去重与清洗（同一文本不重复插入；过滤空白）
    chunks = [c.strip() for c in chunks if c and c.strip()]
    chunks = _unique_preserve(chunks)
    logger.info(f"[LoadFile-Para] 去重后 chunk 数: {len(chunks)}")

    embeddings = get_embedding(chunks)
    to_insert = [{"vector": emb, "text": txt} for emb, txt in zip(embeddings, chunks)]
    client.insert(collection_name=COLLECTION_NAME, data=to_insert)
    client.flush(COLLECTION_NAME)
    logger.success(f"[LoadFile-Para] 成功插入 {len(to_insert)} 条记录")


# ==== FastAPI 接口 ====
app = FastAPI()

frontend_dir = Path(__file__).resolve().parent / "frontend"
app.mount("/frontend", StaticFiles(directory=frontend_dir), name="frontend")


@app.get("/", include_in_schema=False)
def frontend_page():
    return RedirectResponse("/frontend/index.html")


class QueryRequest(BaseModel):
    query: str
    top_k: Optional[int] = Field(default=DEFAULT_TOP_K, ge=1, le=MILVUS_RECALL_LIMIT)
    history: list[ConversationTurn] = Field(default_factory=list, max_length=MAX_CONTEXT_TURNS)

class DocInput(BaseModel):
    text: str


class IngestFileSpec(BaseModel):
    file_path: str
    overlap_ratio: Optional[float] = 0.0

@app.post("/rag")
def rag_answer(req: QueryRequest):
    logger.info(f"[API] /rag 请求，query: {req.query!r}")
    history = [turn.model_dump(exclude_none=True) for turn in req.history]
    try:
        query = resolve_rag_query(req.query, history)
        context = search(query, top_k=req.top_k)
        if not context:
            raise HTTPException(status_code=404, detail="未找到相关文档")
        answer = chat_generate(query, context, history=history)
    except (RuntimeError, RequestException, MilvusException) as error:
        logger.warning("知识问答生成失败：{}", type(error).__name__)
        raise HTTPException(status_code=502, detail="知识问答暂时无法生成，请稍后重试。") from error
    return {"answer": answer, "docs": context}

class RoleplayRequest(BaseModel):
    query: str = Field(min_length=1, max_length=500)
    history: list[ConversationTurn] = Field(default_factory=list, max_length=MAX_CONTEXT_TURNS)


@app.post("/roleplay")
def roleplay_answer(req: RoleplayRequest):
    try:
        history = [turn.model_dump(exclude_none=True) for turn in req.history]
        return generate_roleplay(req.query.strip(), search, history)
    except PersonRequired as error:
        raise HTTPException(status_code=400, detail=str(error)) from error
    except NoPersonEvidence as error:
        raise HTTPException(status_code=404, detail=str(error)) from error
    except WebResearchUnavailable as error:
        raise HTTPException(status_code=503, detail=str(error)) from error
    except RoleplayVoiceError as error:
        raise HTTPException(status_code=502, detail=str(error)) from error
    except RuntimeError as error:
        if not API_KEY:
            raise HTTPException(status_code=503, detail="请在 config/api-key.json 中填写 SILICONFLOW_API_KEY。") from error
        raise HTTPException(status_code=502, detail="名师模拟暂时不可用，请稍后重试。") from error


class RoundtableRequest(BaseModel):
    topic: str = Field(min_length=1, max_length=500)
    participants: list[str] = Field(min_length=MIN_PARTICIPANTS, max_length=MAX_PARTICIPANTS)
    max_rounds: int = Field(default=DEFAULT_ROUNDS, ge=1, le=MAX_ROUNDS)


class RoundtableMessage(BaseModel):
    role: Literal["user", "assistant"]
    content: str = Field(min_length=1, max_length=1500)


class RoundtableSetupRequest(BaseModel):
    messages: list[RoundtableMessage] = Field(min_length=1, max_length=24)


@app.post("/roundtable/prepare")
def roundtable_prepare(req: RoundtableSetupRequest) -> RoundtablePlan:
    for index, message in enumerate(req.messages):
        role = "user" if index % 2 == 0 else "assistant"
        if message.role != role or not message.content.strip():
            raise HTTPException(status_code=400, detail="会前对话格式有误。")
    if req.messages[-1].role != "user":
        raise HTTPException(status_code=400, detail="请先发送你的回复。")
    if not API_KEY:
        raise HTTPException(status_code=503, detail="请在 config/api-key.json 中填写 SILICONFLOW_API_KEY。")

    try:
        return prepare_roundtable([message.model_dump() for message in req.messages], search)
    except (RuntimeError, RequestException, MilvusException) as error:
        logger.warning("圆桌准备失败：{}", type(error).__name__)
        raise HTTPException(status_code=502, detail="暂时无法准备圆桌会议，请重试。") from error


def _validate_roundtable(req: RoundtableRequest) -> tuple[str, list[str]]:
    topic = req.topic.strip()
    participants = [name.strip() for name in req.participants]
    if not topic:
        raise HTTPException(status_code=400, detail="请输入讨论议题。")
    if not all(valid_participant_name(name) for name in participants):
        raise HTTPException(status_code=400, detail="请输入有效的参会名师姓名。")
    if len({name.casefold() for name in participants}) != len(participants):
        raise HTTPException(status_code=400, detail="请选择不同的名师。")
    if not API_KEY:
        raise HTTPException(status_code=503, detail="请在 config/api-key.json 中填写 SILICONFLOW_API_KEY。")

    return topic, participants


@app.post("/roundtable")
def roundtable_answer(req: RoundtableRequest) -> RoundtableResult:
    topic, participants = _validate_roundtable(req)
    try:
        return generate_roundtable(topic, participants, search, req.max_rounds)
    except NoPersonEvidence as error:
        raise HTTPException(status_code=404, detail=str(error)) from error
    except (RuntimeError, RequestException, MilvusException) as error:
        logger.warning("圆桌会议生成失败：{}", type(error).__name__)
        raise HTTPException(status_code=502, detail="圆桌会议生成失败，请稍后重试。") from error


@app.post("/roundtable/stream")
def roundtable_stream(req: RoundtableRequest) -> StreamingResponse:
    topic, participants = _validate_roundtable(req)

    def events():
        try:
            with closing(iter_roundtable(topic, participants, search, req.max_rounds)) as discussion:
                for event in discussion:
                    if isinstance(event, RoundtableSources):
                        payload = {"type": "references", **asdict(event)}
                    elif isinstance(event, CompletedRound):
                        payload = {"type": "round", **asdict(event)}
                    else:
                        payload = {
                            "type": "summary",
                            "summary": event.summary,
                            "finish_reason": event.finish_reason,
                        }
                    yield json.dumps(payload, ensure_ascii=False) + "\n"
        except NoPersonEvidence as error:
            yield json.dumps({"type": "error", "detail": str(error)}, ensure_ascii=False) + "\n"
        except (RuntimeError, RequestException, MilvusException) as error:
            logger.warning("圆桌会议生成失败：{}", type(error).__name__)
            detail = "讨论生成中断，请稍后重试。"
            yield json.dumps({"type": "error", "detail": detail}, ensure_ascii=False) + "\n"

    return StreamingResponse(
        events(),
        media_type="application/x-ndjson",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


@app.post("/add_doc")
def add_doc(doc: DocInput):
    logger.info(f"[API] /add_doc 请求文本长度: {len(doc.text)}")
    # 单条插入（不推荐）：也可以 reuse document_to_milvus
    chunks = [doc.text.strip()]
    embeddings = get_embedding(chunks)
    to_insert = [{"vector": embeddings[0], "text": chunks[0]}]
    client.insert(collection_name=COLLECTION_NAME, data=to_insert)
    client.flush(COLLECTION_NAME)
    return {"status": "ok"}

@app.post("/ingest_file")
def ingest_file(spec: IngestFileSpec):
    """接收参数 {file_path: str, overlap_ratio: float} 并进行入库。"""
    fp = spec.file_path
    ov = spec.overlap_ratio or 0.0
    try:
        document_to_milvus(fp, overlap_ratio=ov)
        return {"status": "ok", "chunks": "done"}
    except Exception as e:
        logger.error(f"[API] /ingest_file 错误: {e}")
        raise HTTPException(status_code=500, detail=str(e))



# ==== 本地测试函数 ====
def test_local_rag(data_path: str):
    logger.info("==== 本地测试开始 ====")
    try:
        document_to_milvus(data_path, overlap_ratio=0.0)
        while True:
            query = input("请输入查询内容 (/bye 退出): ").strip()
            if query.lower() == "/bye":
                logger.info("==== 测试结束 ====")
                break
            context = search(query=query, top_k=3)
            logger.info("=== 检索片段 ===")
            for i, doc in enumerate(context, 1):
                logger.info(f"[{i}] {doc}")
            answer = chat_generate(query, context)
            logger.success("=== 最终回答 ===\n" + answer)
    except Exception as e:
        logger.error(f"[Test] 本地测试失败: {e}")
        logger.info("==== 本地测试结束 ====")


if __name__ == "__main__":
    data_path = "data/raw/masters_ecnu.md"
    test_local_rag(data_path)
