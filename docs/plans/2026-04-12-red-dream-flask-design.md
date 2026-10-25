# 红楼梦分析 Flask 应用 — 设计文档

**日期：** 2026-04-12  
**项目路径：** /Users/nellertcai/RedDreamFlask

---

## 1. 项目目标

构建一个基于 Flask 的红楼梦智能分析平台，支持：
- 人物、关系、事件的结构化图谱可视化（D3.js 交互图谱）
- 基于图谱 + RAG 历史知识库的 AI 深度对话分析
- 会话历史作为知识库（分层存储 + 向量检索）
- 批量删除/导出会话，并同步清理知识库引用
- 古典中国风 UI（水墨风，朱砂红 + 深墨色）

---

## 2. 技术栈

| 层次 | 技术 |
|------|------|
| 后端框架 | Flask + Flask-SQLAlchemy |
| AI 接入 | ZenMux API（OpenAI 兼容）`https://zenmux.ai/api/v1` |
| 向量库 | ChromaDB（本地持久化） |
| 向量模型 | sentence-transformers `paraphrase-multilingual-MiniLM-L12-v2` |
| 数据库 | SQLite |
| 加密 | cryptography（AES-256，密钥派生自机器唯一标识） |
| 前端图谱 | D3.js（CDN，force-directed graph） |
| 字体 | Noto Serif SC（Google Fonts） |

---

## 3. 项目结构

```
RedDreamFlask/
├── app/
│   ├── __init__.py
│   ├── models.py
│   ├── blueprints/
│   │   ├── chat.py          # 对话 + 流式回答（SSE）
│   │   ├── graph.py         # 人物关系图谱 API
│   │   ├── sessions.py      # 会话管理（增删导出）
│   │   └── settings.py      # API Key + 模型配置
│   ├── services/
│   │   ├── ai_service.py    # ZenMux API 流式调用
│   │   ├── rag_service.py   # ChromaDB 向量检索
│   │   ├── context_builder.py  # 上下文组装
│   │   └── summary_service.py  # 历史会话摘要压缩
│   ├── data/
│   │   ├── characters.json  # 预处理人物数据
│   │   ├── relations.json   # 人物关系图谱
│   │   └── events.json      # 事件数据
│   └── static/
│       ├── css/style.css
│       └── js/
│           ├── graph.js     # D3.js 图谱
│           ├── chat.js      # 对话 + SSE
│           └── settings.js  # 设置页面
│   └── templates/
│       ├── base.html
│       ├── index.html       # 主页（三栏布局）
│       └── settings.html
├── scripts/
│   └── preprocess.py        # 初始化数据（从 GitHub 数据源导入）
├── config.py
├── requirements.txt
└── run.py
```

---

## 4. 数据模型（SQLite）

```sql
-- 会话
sessions: id, title, created_at, updated_at, is_archived

-- 消息
messages: id, session_id, role(user/assistant), content, created_at, tokens_used

-- 会话摘要（知识库）
session_summaries: id, session_id, summary, topics(JSON), created_at

-- 设置
settings: key, value(AES加密), updated_at
```

---

## 5. 预处理数据结构

```json
// characters.json
{
  "贾宝玉": {
    "family": "贾府", "role": "主角",
    "aliases": ["宝玉"], "chapter_intro": 3,
    "personality": "...", "fate": "..."
  }
}

// relations.json
[
  {
    "source": "贾宝玉", "target": "林黛玉",
    "type": "恋人", "strength": 9,
    "events": ["初见", "共读西厢"], "chapters": [3, 23]
  }
]

// events.json
[
  {
    "id": "e001", "name": "黛玉进府", "chapter": 3,
    "characters": ["林黛玉", "贾宝玉", "贾母"],
    "cause": "...", "consequence": "...",
    "relation_changes": [
      {"pair": ["宝玉", "黛玉"], "before": "陌生", "after": "初识"}
    ]
  }
]
```

数据来源：
- https://gist.github.com/gaolei786/3215502
- https://github.com/cyy0523xc/hongloumeng-nlp
- https://github.com/kirklin/dream-of-red-mansions-note
- 原文：http://www.purepen.com/hlm/

---

## 6. AI 服务与上下文组装

### 上下文优先级（从高到低）
1. System Prompt：红楼梦研究专家角色 + 相关人物/事件图谱数据
2. RAG 检索：从 ChromaDB 取最相关历史会话摘要（top-3）
3. 当前会话近期消息（最近 10 条全量保留）
4. 用户当前提问

### 摘要触发条件
- 会话消息超过 20 条，自动调用 AI 生成摘要
- 摘要 + 涉及人物/事件标签一起向量化存入 ChromaDB

### 可用模型（设置页面可增删）
- `anthropic/claude-sonnet-4.6`
- `z-ai/glm-5v-turbo`
- `openai/gpt-5.4`

---

## 7. 前端 UI 规范

### 配色（古典中国风）
```css
--bg-primary:  #1a0a00   /* 深墨色背景 */
--accent-red:  #c0392b   /* 朱砂红 */
--accent-gold: #d4a017   /* 金色点缀 */
--text-main:   #f5e6c8   /* 宣纸米白 */
--border:      #5a3010   /* 深棕边框 */
```

### 三栏布局
```
┌──────────┬─────────────────────┬──────────────┐
│ 会话列表  │    对话区（主区）     │   图谱浮层   │
│ + 新会话  │  [消息气泡流]        │  D3.js       │
│ [批量选择]│  [人物/事件标签]     │  force graph │
│ [删除]   │  ─────────────────  │              │
│ [导出]   │  [输入框 + 发送]     │  点击节点    │
└──────────┴─────────────────────┴──────────────┘
```

### 图谱交互
- 节点大小 = 人物出场章回数
- 边颜色：红=亲情/爱情，蓝=友谊，灰=从属，黑=对立
- 点击节点 → 自动发起该人物分析对话
- 对话涉及人物时 → 图谱节点高亮
- 筛选：按家族 / 关系类型 / 章回范围

---

## 8. API 接口

| 方法 | 路径 | 功能 |
|------|------|------|
| POST | /api/chat/stream | 流式对话（SSE） |
| GET | /api/chat/sessions | 会话列表 |
| POST | /api/chat/sessions | 新建会话 |
| DELETE | /api/chat/sessions | 批量删除会话 |
| GET | /api/chat/sessions/\<id\> | 会话消息记录 |
| GET | /api/chat/sessions/export | 批量导出（JSON/MD） |
| GET | /api/graph/data | 完整图谱数据 |
| GET | /api/graph/character/\<name\> | 人物详情 + 局部关系 |
| GET | /api/graph/event/\<id\> | 事件详情 + 关系变化 |
| GET | /api/settings | 获取配置（Key 脱敏） |
| POST | /api/settings | 保存 API Key + 模型列表 |
| GET | /api/knowledge/search | 知识库搜索 |

---

## 9. 知识库一致性

删除会话时同步：
1. 查找对应 session_summaries
2. ChromaDB 删除对应向量
3. SQLite 级联删除（messages → summaries → session）

确保已删会话不再被 RAG 检索引用。

---

## 10. API Key 安全存储

- AES-256 加密，密钥派生自机器唯一标识（`uuid.getnode()`）
- UI 显示：`●●●●●●xxxx`（后 4 位明文）
- 设置页面支持增删模型名称

---

## 实施计划

1. 项目骨架 + Flask 初始化 + SQLite 模型
2. preprocess.py 导入红楼梦结构化数据
3. AI 服务 + RAG 服务（ChromaDB）
4. chat / graph / sessions / settings 四个 Blueprint
5. 古典风前端（三栏布局 + D3.js 图谱）
6. 流式 SSE 对话 + 会话管理（批量删除/导出）
7. 设置页面（加密 API Key + 模型管理）
8. 端到端联调测试
