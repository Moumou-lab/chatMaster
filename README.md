# chatMaster：基于意图增强型混合推理机制的人物科普教育Agent
# 师大先生 — 人物科普教育认知智能体 (MECA)

![项目所属单位](./docs/images/单位所属.png)

## 📌 项目简介

“师大先生”是基于意图增强型混合推理机制构建的人物科普教育认知智能体（Master Education Cognitive LLM Agent，MECA）。项目借助上海市各大高校权威名师库资源，以高质量的人物科普教育数据为支撑，构建了具有“三层认知架构”的智能教育 Agent，通过“意图感知 → 知识推理 → 教育执行”闭环决策范式，旨在实现教育服务在认知交互方面的全新升级。

---

## ✨ 核心特点

- **三层认知架构**  
  - **感知层-MEduIA：** 部署轻量级语言模型，对用户查询进行意图解构与需求映射。  
  - **推理层-意图增强型混合推理：** 设计并实现意图增强型混合推理机制，将领域知识、用户意图与教育策略的思维链推理进行深度融合。  
  - **行动层-大语言模型：** 采用 LoRA+监督微调的大语言模型作为教学执行器，实现认知过程与知识输出的精准对齐。

- **意图增强型混合推理机制**  
  通过用户意图驱动动态选择教学策略，充分挖掘模型内化的领域知识，从而提升科普教育问题的解决能力和交互质量。

- **高质量问答数据集**  
  基于上海各大高校权威名师库资源，构建了涵盖生平事迹、学术理念、教育贡献等多个维度的人物知识问答数据集，填补了国内该领域语料的空白。

---

## 🧠 项目架构

![项目架构图](./docs/images/师大先生架构图.png)

---

## 📚 数据集说明

该数据集主要基于上海市各大高校官方名师库的权威资源构建，特点如下：

- **数据精准对齐**：本文基于上海市各大高校权威名师库资源，结合人工筛查与GPT-4o模型的深度语义分析，系统性地整理各人物的简介信息，确保原始数据的准确性与一致性
- **内容维度**：本文在数据构建过程中，充分挖掘个人生平、学术成就、教育理念及人物关系等关键要素，为每位人物构建8至10组涵盖多个维度的高质量、细粒度、高灵活度问答对，共计2万余条
- **结构化语义**：问答不仅提供了事实性陈述，还引入“育人体系”、“实践范式”等结构化字段，以多维标注构建人物科普教育认知的时空语义图谱
......

![数据集框架图](./docs/images/数据集框架图.png)
---

## RAG 检索服务（Milvus Lite）

使用 Milvus Lite 作为向量数据库，为 Agent 提供 RAG 检索能力。

### 准备

- Markdown 和其他 UTF-8 文本保存在 `data/raw/`，可随 Git 提交。
- 默认向量库保存在 `data/vectors/`，启动时会自动创建目录，Git 会忽略该目录。
- 安装依赖（新增 `openai` SDK）：
  - `pip install -r requirements.txt`
- 复制 `config/api-key-example.json` 为 `config/api-key.json`，保留模板中的三个键名，填写 `SILICONFLOW_API_KEY`，并按需填写联网搜索和重排序密钥。真实配置文件已加入忽略规则。
- 可选环境变量：
    - `export RAG_DB_FILE=./data/vectors/rag_local.db`
    - `export RAG_COLLECTION_NAME=rag_documents`
    - `export RAG_EMBEDDING_DIM=1024`  # 请与实际嵌入模型维度保持一致
    - `export RAG_BASE_URL=https://api.siliconflow.cn/v1/`  # OpenAI 兼容接口根地址
    - `export RAG_CHAT_MODEL=deepseek-ai/DeepSeek-V4.1-Flash`  # 对话模型
    - `export RAG_CHAT_MAX_TOKENS=512`
    - `export RAG_ENABLE_THINKING=false`  # 是否开启思考
    - `export RAG_THINKING_BUDGET=1024`  # 思考 token 预算
    - `export RAG_CHAT_TIMEOUT=60`

### 运行 API 服务

- 开发运行：
  - `uvicorn app:app --reload --host 0.0.0.0 --port 8888`
- Web 服务启动和 `python app.py` 进入命令行问答前，都会递归扫描 `data/raw/` 并导入其中的文本文件。新段落通过 SiliconFlow 分批生成向量后写入本地库，已入库的相同段落直接跳过。单个文件失败时会记录文件名和错误，并继续处理其他文件。

#### 后台运行

在项目根目录执行以下命令。关闭终端后，服务会继续监听 `0.0.0.0:8888`。

```bash
mkdir -p data/vectors
nohup uvicorn app:app --host 0.0.0.0 --port 8888 \
  </dev/null >>data/vectors/chatmaster.log 2>&1 &
echo "$!" > data/vectors/chatmaster.pid
```

用 `tail -f data/vectors/chatmaster.log` 查看运行日志。

#### 关闭服务

前台运行时，在启动服务的终端按 `Ctrl+C`。后台运行时，在项目根目录执行以下命令。

```bash
kill "$(cat data/vectors/chatmaster.pid)" && rm data/vectors/chatmaster.pid
```

### 使用示例

- 手动导入文件：
  - `POST /ingest_file`，Body: `{ "file_path": "data/raw/xxx.md", "overlap_ratio": 0.0 }`
  - 文件导入和 `POST /add_doc` 都会按段落正文查重。响应中的 `inserted` 和 `skipped` 分别表示新增和跳过的重复段落数。重复段落不会重新生成向量。
- RAG 问答：
  - `POST /rag`，Body: `{ "query": "你的问题", "top_k": 3 }`
  - 对「介绍一位复旦的地理老师」这类按学校和学科找老师的问题，优先查找标题包含学科、正文提及学校的人物资料。没有匹配的人物资料时，继续走向量检索。
  - 库内未召回资料，或资料不足以回答时，由模型调用 `web_search` 补充，再结合库内和网页资料作答。知识问答、名师角色扮演、圆桌均使用同一个工具。配置 `TAVILY_API_KEY` 后，每次用户请求最多执行一次实际搜索。

### Jev 相关性筛选

Milvus 每次最多召回 10 条候选。配置 `config/api-key.json` 的 `JEVMODEL_API_KEY` 后，Jev 对每条候选判断它是否有助于回答当前查询，按相关性降序排列，剔除低于阈值的候选。知识问答默认将最多 3 条筛选结果送入生成模型，`top_k` 指筛选后的返回上限。

- 默认阈值是 0.5，可通过环境变量 `RAG_JEV_MIN_RELEVANCE` 调整，范围为 0 至 1。
- 真实 key 保存在本地 JSON，修改后重启服务。未配置 key 或 Jev 请求失败时沿用 Milvus 顺序。Jev 成功判断全部候选不相关时，按未找到资料处理。
- Jev 会收到当前检索查询和候选段落的前 2,000 字符作为判定材料。名师扮演和圆桌的库内召回也走这个筛选流程。

### 多轮对话

知识问答和名师角色扮演会在当前页面保留对话。后端使用最近 6 次成功问答来理解追问，可以用「新对话」清空上下文。角色扮演可以沿用上轮名师，也可以在新问题中点名切换。

- `POST /rag` 和 `POST /roleplay` 都可携带 `history`，每项包含 `query` 和 `answer`。角色扮演还携带上一轮接口返回的 `person`。
- 历史用于解析指代和承接问题，回答的事实与引用来自当轮资料。省略 `history` 可直接发起单轮查询。

### 名师角色扮演

从首页进入「名师角色扮演」，输入「介绍曹锡华」等问题。后端先检索 Milvus，模型按需调用联网搜索工具。回答展示资料出处，人物头像用姓名生成。联网结果只用于本次回答。

- `POST /roleplay`，Body 为 `{"query": "介绍曹锡华"}`。
- 模型读取 `config/api-key.json` 中的 `SILICONFLOW_API_KEY`，联网搜索使用同一文件中的 `TAVILY_API_KEY`，搜索深度为 `basic`。

### 圆桌会议

从首页进入「圆桌会议」并输入议题。会前助手可通过多轮对话确认 2 至 5 位名师，支持指定姓名、按领域筛选或从库内推荐。确认阵容后，设置 1 至 5 轮的讨论上限，默认 3 轮。

- `POST /roundtable/prepare` 接收 `{"messages": [{"role": "user", "content": "讨论数学基础训练，请推荐数学和教育领域的名师"}]}`，返回补充问题或可执行的参会方案。
- `POST /roundtable` 接收 `{"topic": "数学课堂如何培养独立思考？", "participants": ["曹锡华", "曹孚", "常道直"], "max_rounds": 3}`，返回各轮发言、结论和资料出处。
- 页面通过 `POST /roundtable/stream` 在每轮完成后展示发言和剩余轮数，并在最后展示方案、适用条件和分歧。
- 会前确认完成后返回 `plan_id`。开始讨论时携带它，可以复用已查到的人物资料。同一服务进程缓存这些计划 30 分钟。
- 开始讨论后按议题检索知识库。主持人在开场前判断是否需要补查议题或指定人物，整场讨论最多联网搜索一次。参会名师和主持人共享议题资料及网页资料，网页出处展示在参考资料中。
- 每位名师在发言时能看到剩余轮数和先前讨论。主持人可以提前收束，达到上限时总结共识、分歧和条件性结论。

### 说明

- API key 从本地 `config/api-key.json` 读取。调整后需重启服务。
- Milvus 客户端在首次启动时自动初始化并确保集合存在。

---

## 📬 联系我们

- 📧 邮箱: `51275901093@stu.ecnu.edu.cn`  
- 🌐 项目主页: [GitHub](https://github.com/Moumou-lab/chatMaster)  
- 💬 参与讨论: [Discussions](https://github.com/Moumou-lab/chatMaster/discussions)
