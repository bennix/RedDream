# 红楼梦 Flask 应用实施计划

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** 构建红楼梦人物/事件/关系分析平台，支持交互图谱、RAG 知识库、古典风 UI 和 ZenMux AI 对话。

**Architecture:** Flask 后端 + SQLite（会话/消息/设置）+ ChromaDB（RAG 向量库）+ 预处理 JSON 图谱数据。前端三栏布局：会话列表 / 对话区 / D3.js 交互图谱，古典水墨风 UI。

**Tech Stack:** Flask, Flask-SQLAlchemy, openai SDK, chromadb, sentence-transformers, cryptography, D3.js, Noto Serif SC

---

## Task 1: 项目骨架 + 依赖

**Files:**
- Create: `requirements.txt`
- Create: `config.py`
- Create: `run.py`
- Create: `app/__init__.py`
- Create: `tests/__init__.py`
- Create: `tests/conftest.py`

**Step 1: 创建 requirements.txt**

```
flask==3.0.3
flask-sqlalchemy==3.1.1
flask-cors==4.0.1
openai==1.30.1
chromadb==0.5.0
sentence-transformers==3.0.1
cryptography==42.0.8
pytest==8.2.0
pytest-flask==1.3.0
```

**Step 2: 创建 config.py**

```python
import os
import uuid

BASE_DIR = os.path.abspath(os.path.dirname(__file__))

class Config:
    SECRET_KEY = os.environ.get('SECRET_KEY', 'hlm-secret-2026')
    SQLALCHEMY_DATABASE_URI = f"sqlite:///{os.path.join(BASE_DIR, 'instance', 'hlm.db')}"
    SQLALCHEMY_TRACK_MODIFICATIONS = False
    CHROMA_PERSIST_DIR = os.path.join(BASE_DIR, 'instance', 'chroma')
    DATA_DIR = os.path.join(BASE_DIR, 'app', 'data')
    # 用机器 MAC 地址派生 AES 密钥
    ENCRYPTION_KEY_SEED = str(uuid.getnode()).encode()
```

**Step 3: 创建 run.py**

```python
from app import create_app

app = create_app()

if __name__ == '__main__':
    app.run(debug=True, port=5000)
```

**Step 4: 创建 app/__init__.py**

```python
import os
from flask import Flask
from flask_sqlalchemy import SQLAlchemy
from flask_cors import CORS
from config import Config

db = SQLAlchemy()

def create_app(config_class=Config):
    app = Flask(__name__)
    app.config.from_object(config_class)
    
    os.makedirs(os.path.join(app.root_path, '..', 'instance'), exist_ok=True)
    
    db.init_app(app)
    CORS(app)
    
    from app.blueprints.chat import chat_bp
    from app.blueprints.graph import graph_bp
    from app.blueprints.sessions import sessions_bp
    from app.blueprints.settings import settings_bp
    from app.blueprints.main import main_bp
    
    app.register_blueprint(main_bp)
    app.register_blueprint(chat_bp, url_prefix='/api/chat')
    app.register_blueprint(graph_bp, url_prefix='/api/graph')
    app.register_blueprint(sessions_bp, url_prefix='/api/sessions')
    app.register_blueprint(settings_bp, url_prefix='/api/settings')
    
    with app.app_context():
        db.create_all()
    
    return app
```

**Step 5: 创建 tests/conftest.py**

```python
import pytest
from app import create_app, db as _db
from config import Config

class TestConfig(Config):
    TESTING = True
    SQLALCHEMY_DATABASE_URI = 'sqlite:///:memory:'
    CHROMA_PERSIST_DIR = '/tmp/test_chroma'

@pytest.fixture
def app():
    app = create_app(TestConfig)
    with app.app_context():
        _db.create_all()
        yield app
        _db.drop_all()

@pytest.fixture
def client(app):
    return app.test_client()
```

**Step 6: 安装依赖**

```bash
cd /Users/nellertcai/RedDreamFlask
python3 -m venv venv
source venv/bin/activate
pip install -r requirements.txt
```

**Step 7: Commit**

```bash
git add .
git commit -m "feat: project skeleton, config, and dependencies"
```

---

## Task 2: SQLite 数据模型

**Files:**
- Create: `app/models.py`
- Create: `tests/test_models.py`

**Step 1: 写失败测试**

```python
# tests/test_models.py
import pytest
from app.models import Session, Message, SessionSummary, Setting

def test_session_create(app):
    from app import db
    with app.app_context():
        s = Session(title='测试会话')
        db.session.add(s)
        db.session.commit()
        assert s.id is not None
        assert s.title == '测试会话'

def test_message_belongs_to_session(app):
    from app import db
    with app.app_context():
        s = Session(title='会话1')
        db.session.add(s)
        db.session.flush()
        m = Message(session_id=s.id, role='user', content='你好')
        db.session.add(m)
        db.session.commit()
        assert len(s.messages) == 1

def test_setting_store(app):
    from app import db
    with app.app_context():
        st = Setting(key='api_key', value='encrypted_value')
        db.session.add(st)
        db.session.commit()
        found = Setting.query.filter_by(key='api_key').first()
        assert found.value == 'encrypted_value'
```

**Step 2: 运行确认失败**

```bash
pytest tests/test_models.py -v
# Expected: ImportError / FAIL
```

**Step 3: 创建 app/models.py**

```python
from datetime import datetime
from app import db
import json

class Session(db.Model):
    __tablename__ = 'sessions'
    id = db.Column(db.Integer, primary_key=True)
    title = db.Column(db.String(200), default='新会话')
    created_at = db.Column(db.DateTime, default=datetime.utcnow)
    updated_at = db.Column(db.DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)
    is_archived = db.Column(db.Boolean, default=False)
    messages = db.relationship('Message', backref='session', lazy=True, cascade='all, delete-orphan')
    summaries = db.relationship('SessionSummary', backref='session', lazy=True, cascade='all, delete-orphan')

    def to_dict(self):
        return {
            'id': self.id, 'title': self.title,
            'created_at': self.created_at.isoformat(),
            'updated_at': self.updated_at.isoformat(),
            'message_count': len(self.messages)
        }

class Message(db.Model):
    __tablename__ = 'messages'
    id = db.Column(db.Integer, primary_key=True)
    session_id = db.Column(db.Integer, db.ForeignKey('sessions.id'), nullable=False)
    role = db.Column(db.String(20), nullable=False)  # user / assistant
    content = db.Column(db.Text, nullable=False)
    created_at = db.Column(db.DateTime, default=datetime.utcnow)
    tokens_used = db.Column(db.Integer, default=0)

    def to_dict(self):
        return {
            'id': self.id, 'role': self.role,
            'content': self.content,
            'created_at': self.created_at.isoformat()
        }

class SessionSummary(db.Model):
    __tablename__ = 'session_summaries'
    id = db.Column(db.Integer, primary_key=True)
    session_id = db.Column(db.Integer, db.ForeignKey('sessions.id'), nullable=False)
    summary = db.Column(db.Text, nullable=False)
    topics = db.Column(db.Text, default='[]')  # JSON list of characters/events
    created_at = db.Column(db.DateTime, default=datetime.utcnow)

    def get_topics(self):
        return json.loads(self.topics)

class Setting(db.Model):
    __tablename__ = 'settings'
    id = db.Column(db.Integer, primary_key=True)
    key = db.Column(db.String(100), unique=True, nullable=False)
    value = db.Column(db.Text, nullable=False)
    updated_at = db.Column(db.DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)
```

**Step 4: 运行测试确认通过**

```bash
pytest tests/test_models.py -v
# Expected: 3 passed
```

**Step 5: Commit**

```bash
git add app/models.py tests/test_models.py
git commit -m "feat: SQLite data models (Session, Message, SessionSummary, Setting)"
```

---

## Task 3: 设置服务（AES-256 加密 API Key）

**Files:**
- Create: `app/services/settings_service.py`
- Create: `tests/test_settings_service.py`

**Step 1: 写失败测试**

```python
# tests/test_settings_service.py
from app.services.settings_service import SettingsService

def test_encrypt_decrypt(app):
    with app.app_context():
        svc = SettingsService()
        original = 'sk-test-key-12345'
        encrypted = svc.encrypt(original)
        assert encrypted != original
        assert svc.decrypt(encrypted) == original

def test_save_and_get_api_key(app):
    with app.app_context():
        svc = SettingsService()
        svc.set('api_key', 'my-secret-key')
        assert svc.get('api_key') == 'my-secret-key'

def test_mask_api_key(app):
    with app.app_context():
        svc = SettingsService()
        masked = svc.mask('sk-abcdefgh1234')
        assert masked.endswith('1234')
        assert '●' in masked
```

**Step 2: 运行确认失败**

```bash
pytest tests/test_settings_service.py -v
# Expected: ImportError
```

**Step 3: 创建 app/services/settings_service.py**

```python
import base64
import hashlib
from cryptography.fernet import Fernet
from flask import current_app
from app import db
from app.models import Setting

class SettingsService:
    def _get_fernet(self):
        seed = current_app.config['ENCRYPTION_KEY_SEED']
        key = base64.urlsafe_b64encode(hashlib.sha256(seed).digest())
        return Fernet(key)

    def encrypt(self, plaintext: str) -> str:
        return self._get_fernet().encrypt(plaintext.encode()).decode()

    def decrypt(self, ciphertext: str) -> str:
        return self._get_fernet().decrypt(ciphertext.encode()).decode()

    def set(self, key: str, value: str):
        encrypted = self.encrypt(value)
        setting = Setting.query.filter_by(key=key).first()
        if setting:
            setting.value = encrypted
        else:
            setting = Setting(key=key, value=encrypted)
            db.session.add(setting)
        db.session.commit()

    def get(self, key: str, default=None) -> str:
        setting = Setting.query.filter_by(key=key).first()
        if not setting:
            return default
        try:
            return self.decrypt(setting.value)
        except Exception:
            return default

    def set_plain(self, key: str, value: str):
        """存储不需要加密的设置（如模型列表）"""
        setting = Setting.query.filter_by(key=key).first()
        if setting:
            setting.value = value
        else:
            setting = Setting(key=key, value=value)
            db.session.add(setting)
        db.session.commit()

    def get_plain(self, key: str, default=None) -> str:
        setting = Setting.query.filter_by(key=key).first()
        return setting.value if setting else default

    def mask(self, value: str) -> str:
        if not value or len(value) < 4:
            return '●●●●'
        return '●' * (len(value) - 4) + value[-4:]

    def get_all_config(self) -> dict:
        import json
        api_key = self.get('api_key', '')
        models_raw = self.get_plain('models', None)
        default_models = [
            'anthropic/claude-sonnet-4.6',
            'z-ai/glm-5v-turbo',
            'openai/gpt-5.4'
        ]
        models = json.loads(models_raw) if models_raw else default_models
        active_model = self.get_plain('active_model', default_models[0])
        return {
            'api_key_masked': self.mask(api_key) if api_key else '',
            'has_api_key': bool(api_key),
            'models': models,
            'active_model': active_model,
            'base_url': 'https://zenmux.ai/api/v1'
        }
```

**Step 4: 运行测试确认通过**

```bash
pytest tests/test_settings_service.py -v
# Expected: 3 passed
```

**Step 5: Commit**

```bash
git add app/services/settings_service.py tests/test_settings_service.py
git commit -m "feat: settings service with AES-256 encrypted API key storage"
```

---

## Task 4: 预处理数据（人物/关系/事件 JSON）

**Files:**
- Create: `app/data/characters.json`
- Create: `app/data/relations.json`
- Create: `app/data/events.json`
- Create: `scripts/preprocess.py`

**Step 1: 创建 app/data/characters.json**（核心人物种子数据）

```json
{
  "贾宝玉": {
    "family": "贾府", "role": "主角", "gender": "男",
    "aliases": ["宝玉", "宝二爷"], "chapter_intro": 3,
    "personality": "多情善感，厌恶仕途经济，尊重女性，叛逆传统",
    "fate": "出家为僧",
    "importance": 100
  },
  "林黛玉": {
    "family": "林府/贾府", "role": "主角", "gender": "女",
    "aliases": ["黛玉", "颦儿", "潇湘妃子"], "chapter_intro": 3,
    "personality": "才华横溢，敏感多愁，孤傲清高，深情执着",
    "fate": "泪尽而逝",
    "importance": 98
  },
  "薛宝钗": {
    "family": "薛府/贾府", "role": "主角", "gender": "女",
    "aliases": ["宝钗", "蘅芜君"], "chapter_intro": 4,
    "personality": "端庄大方，随分从时，心机深沉，处事圆滑",
    "fate": "独守空房",
    "importance": 95
  },
  "王熙凤": {
    "family": "贾府", "role": "管理者", "gender": "女",
    "aliases": ["凤姐", "琏二奶奶"], "chapter_intro": 3,
    "personality": "精明强干，泼辣狠毒，贪财弄权，八面玲珑",
    "fate": "机关算尽太聪明，反误了卿卿性命",
    "importance": 90
  },
  "贾母": {
    "family": "贾府", "role": "家长", "gender": "女",
    "aliases": ["老太太", "史太君"], "chapter_intro": 3,
    "personality": "慈祥权威，享乐主义，偏爱宝玉",
    "fate": "寿终正寝",
    "importance": 85
  },
  "贾政": {
    "family": "贾府", "role": "长辈", "gender": "男",
    "aliases": ["二老爷"], "chapter_intro": 2,
    "personality": "迂腐守旧，重视功名，严厉古板",
    "fate": "晚年孤独",
    "importance": 70
  },
  "贾琏": {
    "family": "贾府", "role": "纨绔", "gender": "男",
    "aliases": ["琏二爷"], "chapter_intro": 6,
    "personality": "好色风流，软弱无能，惧内",
    "fate": "家道中落",
    "importance": 65
  },
  "史湘云": {
    "family": "史府/贾府", "role": "金陵十二钗", "gender": "女",
    "aliases": ["湘云", "枕霞旧友"], "chapter_intro": 20,
    "personality": "豪爽开朗，才思敏捷，洒脱不羁",
    "fate": "英豪阔大宽宏量",
    "importance": 75
  },
  "妙玉": {
    "family": "玄墓蟠香寺", "role": "金陵十二钗", "gender": "女",
    "aliases": ["槛外人"], "chapter_intro": 18,
    "personality": "孤高自傲，洁癖清冷，内心矛盾",
    "fate": "终陷淖泥中",
    "importance": 60
  },
  "贾探春": {
    "family": "贾府", "role": "金陵十二钗", "gender": "女",
    "aliases": ["探春", "蕉下客"], "chapter_intro": 3,
    "personality": "精明干练，志向远大，改革意识强",
    "fate": "远嫁他乡",
    "importance": 70
  },
  "晴雯": {
    "family": "贾府(丫鬟)", "role": "丫鬟", "gender": "女",
    "aliases": ["晴雯"], "chapter_intro": 8,
    "personality": "心比天高，直率刚烈，嫉恶如仇",
    "fate": "被逐出贾府，含冤而死",
    "importance": 65
  },
  "袭人": {
    "family": "贾府(丫鬟)", "role": "丫鬟", "gender": "女",
    "aliases": ["袭人", "花袭人"], "chapter_intro": 3,
    "personality": "温柔贤惠，忠心耿耿，善于周旋",
    "fate": "嫁给蒋玉菡",
    "importance": 60
  }
}
```

**Step 2: 创建 app/data/relations.json**

```json
[
  {"source": "贾宝玉", "target": "林黛玉", "type": "恋人", "subtype": "爱情", "strength": 10, "chapters": [3, 23, 32, 57, 97], "description": "木石前盟，前世情缘，两情相悦却终不能相守"},
  {"source": "贾宝玉", "target": "薛宝钗", "type": "夫妻", "subtype": "婚姻", "strength": 6, "chapters": [4, 28, 97], "description": "金玉良缘，奉父母之命成婚，宝玉心中始终是黛玉"},
  {"source": "贾宝玉", "target": "贾母", "type": "祖孙", "subtype": "亲情", "strength": 9, "chapters": [3, 25, 33], "description": "贾母最宠爱的孙子，视若掌上明珠"},
  {"source": "贾宝玉", "target": "贾政", "type": "父子", "subtype": "亲情", "strength": 4, "chapters": [2, 17, 33], "description": "父子关系紧张，贾政严厉管教，宝玉叛逆抵抗"},
  {"source": "贾宝玉", "target": "王熙凤", "type": "堂兄妹", "subtype": "亲情", "strength": 7, "chapters": [3, 25], "description": "凤姐对宝玉疼爱有加，关系亲密"},
  {"source": "贾宝玉", "target": "史湘云", "type": "表兄妹", "subtype": "友情", "strength": 8, "chapters": [20, 31, 62], "description": "青梅竹马，志趣相投，关系融洽"},
  {"source": "贾宝玉", "target": "晴雯", "type": "主仆", "subtype": "情谊", "strength": 8, "chapters": [8, 52, 77], "description": "宝玉最心疼的丫鬟，晴雯被逐宝玉悲痛"},
  {"source": "贾宝玉", "target": "袭人", "type": "主仆", "subtype": "情谊", "strength": 7, "chapters": [3, 6, 120], "description": "袭人是宝玉最亲近的丫鬟，忠心服侍"},
  {"source": "林黛玉", "target": "薛宝钗", "type": "竞争", "subtype": "情敌", "strength": 7, "chapters": [5, 28, 45], "description": "同住贾府，同爱宝玉，从猜疑对立到惺惺相惜"},
  {"source": "林黛玉", "target": "贾母", "type": "祖孙", "subtype": "亲情", "strength": 8, "chapters": [3, 25, 57], "description": "贾母的外孙女，接入贾府抚养，甚为疼爱"},
  {"source": "王熙凤", "target": "贾琏", "type": "夫妻", "subtype": "婚姻", "strength": 5, "chapters": [3, 12, 65], "description": "凤姐当家理事，贾琏惧内，夫妻矛盾重重"},
  {"source": "王熙凤", "target": "贾母", "type": "孙媳", "subtype": "亲情", "strength": 8, "chapters": [3, 38], "description": "凤姐善于奉承贾母，深得欢心"},
  {"source": "贾探春", "target": "贾宝玉", "type": "兄妹", "subtype": "亲情", "strength": 7, "chapters": [3, 55, 70], "description": "同父异母的兄妹，关系尚好"},
  {"source": "妙玉", "target": "贾宝玉", "type": "友人", "subtype": "情谊", "strength": 6, "chapters": [18, 41, 63], "description": "妙玉送宝玉生日帖，有隐情在内"},
  {"source": "薛宝钗", "target": "史湘云", "type": "姐妹", "subtype": "友情", "strength": 8, "chapters": [20, 37, 62], "description": "两人性格相近，关系亲密"}
]
```

**Step 3: 创建 app/data/events.json**

```json
[
  {
    "id": "e001", "name": "黛玉进府", "chapter": 3,
    "characters": ["林黛玉", "贾宝玉", "贾母", "王熙凤"],
    "description": "林黛玉进入贾府，初见众人，宝黛一见如故",
    "cause": "黛玉母亲去世，父亲林如海送她入贾府投靠外祖母",
    "consequence": "宝黛相识，木石前盟开始在现世延续",
    "relation_changes": [
      {"pair": ["贾宝玉", "林黛玉"], "before": "陌生", "after": "一见如故，似曾相识"}
    ],
    "significance": "全书最重要的引子事件，确立主线情感关系"
  },
  {
    "id": "e002", "name": "宝玉挨打", "chapter": 33,
    "characters": ["贾宝玉", "贾政", "王夫人", "林黛玉", "薛宝钗"],
    "description": "贾政得知宝玉与优伶忠顺王府戏子往来，又听信谗言，将宝玉打得半死",
    "cause": "贾环告密，忠顺王府索人，贾政怒其不争",
    "consequence": "宝玉与贾政矛盾激化；黛玉探视宝玉，情感升温；宝钗送药展现关怀",
    "relation_changes": [
      {"pair": ["贾宝玉", "贾政"], "before": "紧张", "after": "更加对立"},
      {"pair": ["贾宝玉", "林黛玉"], "before": "相互爱慕", "after": "感情更深"},
      {"pair": ["贾宝玉", "薛宝钗"], "before": "普通", "after": "宝钗在宝玉心中形象提升"}
    ],
    "significance": "宝玉成长的转折点，各方人物情感立场清晰化"
  },
  {
    "id": "e003", "name": "共读西厢", "chapter": 23,
    "characters": ["贾宝玉", "林黛玉"],
    "description": "宝玉在沁芳亭读《西厢记》，黛玉偶遇，两人共读，产生共鸣",
    "cause": "宝玉私购禁书，在园中偷读",
    "consequence": "两人情感进一步深化，以《西厢记》语言互诉衷肠",
    "relation_changes": [
      {"pair": ["贾宝玉", "林黛玉"], "before": "两情相悦", "after": "借书中语表白，感情更深一层"}
    ],
    "significance": "宝黛爱情的诗意高峰，借《西厢》互表心意"
  },
  {
    "id": "e004", "name": "抄检大观园", "chapter": 74,
    "characters": ["王熙凤", "王夫人", "晴雯", "贾宝玉", "探春"],
    "description": "王夫人命人抄检大观园，晴雯被诬陷撵出，探春愤而反抗",
    "cause": "绣春囊事件引发王夫人疑心，命凤姐彻查",
    "consequence": "晴雯被撵出，含冤去世；探春对贾府衰败有预感；大观园盛景不再",
    "relation_changes": [
      {"pair": ["贾宝玉", "晴雯"], "before": "主仆情深", "after": "生死永别"},
      {"pair": ["王夫人", "晴雯"], "before": "隐患", "after": "彻底决裂"},
      {"pair": ["贾探春", "王熙凤"], "before": "配合", "after": "探春不满凤姐做法"}
    ],
    "significance": "贾府衰败的加速点，大观园众女儿命运开始分崩离析"
  },
  {
    "id": "e005", "name": "元妃省亲", "chapter": 18,
    "characters": ["贾元春", "贾宝玉", "贾母", "贾政", "林黛玉", "薛宝钗"],
    "description": "贾贵妃元春回家省亲，大观园落成，宝玉作诗受赞",
    "cause": "贾元春晋封贵妃，皇帝恩准省亲",
    "consequence": "大观园建成，宝玉等人入住，青春群像时代开始",
    "relation_changes": [
      {"pair": ["贾宝玉", "贾政"], "before": "紧张", "after": "宝玉因诗才获父亲暂时认可"}
    ],
    "significance": "贾府极盛时期的象征，大观园成为全书舞台"
  },
  {
    "id": "e006", "name": "黛玉葬花", "chapter": 27,
    "characters": ["林黛玉", "贾宝玉"],
    "description": "黛玉因误会宝玉，独自葬花吟诗，宝玉偶听，感同身受",
    "cause": "黛玉去怡红院找宝玉，袭人未开门，误以为被薄待",
    "consequence": "宝玉对黛玉身世处境更加理解，感情更深",
    "relation_changes": [
      {"pair": ["贾宝玉", "林黛玉"], "before": "有嫌隙", "after": "误会消散，宝玉更怜黛玉"}
    ],
    "significance": "黛玉性格与命运的诗意预言，《葬花吟》是全书最重要的诗作"
  }
]
```

**Step 4: 创建 scripts/preprocess.py**

```python
#!/usr/bin/env python3
"""
初始化红楼梦知识库数据。
运行方式: python scripts/preprocess.py
"""
import sys
import os
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from app import create_app, db
from config import Config
import json

def verify_data():
    data_dir = os.path.join(os.path.dirname(os.path.dirname(__file__)), 'app', 'data')
    files = ['characters.json', 'relations.json', 'events.json']
    for f in files:
        path = os.path.join(data_dir, f)
        if not os.path.exists(path):
            print(f"Missing: {path}")
            return False
        with open(path, encoding='utf-8') as fp:
            data = json.load(fp)
        print(f"✓ {f}: {len(data)} items")
    return True

if __name__ == '__main__':
    app = create_app()
    with app.app_context():
        db.create_all()
        print("Database initialized.")
    
    print("\nVerifying data files...")
    if verify_data():
        print("\n✓ All data ready.")
    else:
        print("\n✗ Some data files missing.")
        sys.exit(1)
```

**Step 5: 运行预处理脚本**

```bash
python scripts/preprocess.py
# Expected: Database initialized. ✓ All data ready.
```

**Step 6: Commit**

```bash
git add app/data/ scripts/preprocess.py
git commit -m "feat: seed data (characters, relations, events) and preprocess script"
```

---

## Task 5: AI 服务（ZenMux 流式调用）

**Files:**
- Create: `app/services/ai_service.py`
- Create: `tests/test_ai_service.py`

**Step 1: 写失败测试（mock 版）**

```python
# tests/test_ai_service.py
from unittest.mock import MagicMock, patch
from app.services.ai_service import AIService

def test_build_messages(app):
    with app.app_context():
        svc = AIService()
        messages = svc.build_messages(
            system="你是专家",
            history=[{"role": "user", "content": "你好"}],
            user_input="宝玉是谁"
        )
        assert messages[0]['role'] == 'system'
        assert messages[-1]['role'] == 'user'
        assert messages[-1]['content'] == '宝玉是谁'

def test_get_client_raises_without_key(app):
    with app.app_context():
        svc = AIService()
        with patch.object(svc.settings_svc, 'get', return_value=None):
            import pytest
            with pytest.raises(ValueError, match='API Key'):
                svc.get_client()
```

**Step 2: 运行确认失败**

```bash
pytest tests/test_ai_service.py -v
# Expected: ImportError
```

**Step 3: 创建 app/services/ai_service.py**

```python
from openai import OpenAI
from app.services.settings_service import SettingsService

class AIService:
    def __init__(self):
        self.settings_svc = SettingsService()

    def get_client(self) -> OpenAI:
        api_key = self.settings_svc.get('api_key')
        if not api_key:
            raise ValueError('API Key 未设置，请在设置页面配置')
        return OpenAI(
            api_key=api_key,
            base_url='https://zenmux.ai/api/v1'
        )

    def get_active_model(self) -> str:
        return self.settings_svc.get_plain(
            'active_model', 'anthropic/claude-sonnet-4.6'
        )

    def build_messages(self, system: str, history: list, user_input: str) -> list:
        messages = [{'role': 'system', 'content': system}]
        messages.extend(history)
        messages.append({'role': 'user', 'content': user_input})
        return messages

    def stream(self, messages: list, model: str = None):
        """返回 generator，yield 每个文本片段"""
        client = self.get_client()
        model = model or self.get_active_model()
        response = client.chat.completions.create(
            model=model,
            messages=messages,
            stream=True
        )
        for chunk in response:
            delta = chunk.choices[0].delta
            if delta.content:
                yield delta.content

    def complete(self, messages: list, model: str = None) -> str:
        """非流式，返回完整回答（用于摘要生成）"""
        client = self.get_client()
        model = model or self.get_active_model()
        response = client.chat.completions.create(
            model=model,
            messages=messages,
            stream=False
        )
        return response.choices[0].message.content
```

**Step 4: 运行测试确认通过**

```bash
pytest tests/test_ai_service.py -v
# Expected: 2 passed
```

**Step 5: Commit**

```bash
git add app/services/ai_service.py tests/test_ai_service.py
git commit -m "feat: AI service with ZenMux streaming support"
```

---

## Task 6: RAG 服务（ChromaDB 向量库）

**Files:**
- Create: `app/services/rag_service.py`
- Create: `tests/test_rag_service.py`

**Step 1: 写失败测试**

```python
# tests/test_rag_service.py
import pytest
from app.services.rag_service import RAGService

def test_add_and_search(app):
    with app.app_context():
        svc = RAGService()
        svc.add_summary(
            summary_id='test-1',
            text='宝玉和黛玉在沁芳亭共读西厢记，两情相悦',
            topics=['贾宝玉', '林黛玉', '共读西厢']
        )
        results = svc.search('宝玉黛玉', top_k=1)
        assert len(results) >= 1
        assert 'text' in results[0]

def test_delete_removes_from_search(app):
    with app.app_context():
        svc = RAGService()
        svc.add_summary('del-1', '这条记录要被删除', ['测试'])
        svc.delete_summaries(['del-1'])
        results = svc.search('这条记录要被删除', top_k=5)
        ids = [r.get('id') for r in results]
        assert 'del-1' not in ids
```

**Step 2: 运行确认失败**

```bash
pytest tests/test_rag_service.py -v
# Expected: ImportError
```

**Step 3: 创建 app/services/rag_service.py**

```python
import chromadb
from chromadb.utils import embedding_functions
from flask import current_app

class RAGService:
    _client = None
    _collection = None

    def _get_collection(self):
        if self._collection is None:
            persist_dir = current_app.config['CHROMA_PERSIST_DIR']
            client = chromadb.PersistentClient(path=persist_dir)
            ef = embedding_functions.SentenceTransformerEmbeddingFunction(
                model_name='paraphrase-multilingual-MiniLM-L12-v2'
            )
            self._collection = client.get_or_create_collection(
                name='hlm_summaries',
                embedding_function=ef,
                metadata={'hnsw:space': 'cosine'}
            )
        return self._collection

    def add_summary(self, summary_id: str, text: str, topics: list):
        col = self._get_collection()
        col.upsert(
            ids=[str(summary_id)],
            documents=[text],
            metadatas=[{'topics': ','.join(topics)}]
        )

    def search(self, query: str, top_k: int = 3) -> list:
        col = self._get_collection()
        try:
            results = col.query(query_texts=[query], n_results=top_k)
        except Exception:
            return []
        
        items = []
        if results and results['ids']:
            for i, doc_id in enumerate(results['ids'][0]):
                items.append({
                    'id': doc_id,
                    'text': results['documents'][0][i],
                    'topics': results['metadatas'][0][i].get('topics', ''),
                    'distance': results['distances'][0][i] if results.get('distances') else 0
                })
        return items

    def delete_summaries(self, summary_ids: list):
        if not summary_ids:
            return
        col = self._get_collection()
        col.delete(ids=[str(sid) for sid in summary_ids])
```

**Step 4: 运行测试确认通过**

```bash
pytest tests/test_rag_service.py -v
# Expected: 2 passed
```

**Step 5: Commit**

```bash
git add app/services/rag_service.py tests/test_rag_service.py
git commit -m "feat: RAG service with ChromaDB vector search"
```

---

## Task 7: 摘要服务 + 上下文组装

**Files:**
- Create: `app/services/summary_service.py`
- Create: `app/services/context_builder.py`

**Step 1: 创建 app/services/summary_service.py**

```python
import json
from app import db
from app.models import Session, Message, SessionSummary
from app.services.ai_service import AIService
from app.services.rag_service import RAGService

SUMMARY_THRESHOLD = 20  # 超过这个消息数触发摘要

class SummaryService:
    def __init__(self):
        self.ai = AIService()
        self.rag = RAGService()

    def should_summarize(self, session_id: int) -> bool:
        count = Message.query.filter_by(session_id=session_id).count()
        existing = SessionSummary.query.filter_by(session_id=session_id).count()
        return count >= SUMMARY_THRESHOLD and existing == 0

    def generate_summary(self, session_id: int) -> SessionSummary:
        messages = Message.query.filter_by(session_id=session_id)\
            .order_by(Message.created_at).all()
        
        conv_text = '\n'.join([f"{m.role}: {m.content}" for m in messages])
        
        prompt = [
            {'role': 'system', 'content': '你是红楼梦研究专家，请对以下对话进行简明摘要，提取核心论点、涉及的人物和事件，输出 JSON 格式：{"summary": "...", "topics": ["人物1", "事件1"]}'},
            {'role': 'user', 'content': f'对话内容：\n{conv_text}'}
        ]
        
        try:
            result = self.ai.complete(prompt)
            data = json.loads(result.strip('```json\n').strip('```'))
        except Exception:
            data = {'summary': conv_text[:500], 'topics': []}
        
        summary = SessionSummary(
            session_id=session_id,
            summary=data.get('summary', ''),
            topics=json.dumps(data.get('topics', []), ensure_ascii=False)
        )
        db.session.add(summary)
        db.session.commit()
        
        # 向量化入 ChromaDB
        self.rag.add_summary(
            summary_id=str(summary.id),
            text=summary.summary,
            topics=data.get('topics', [])
        )
        return summary
```

**Step 2: 创建 app/services/context_builder.py**

```python
import json
import os
from flask import current_app
from app.models import Message
from app.services.rag_service import RAGService

RECENT_MESSAGES_LIMIT = 10

class ContextBuilder:
    def __init__(self):
        self.rag = RAGService()

    def _load_data(self, filename: str) -> dict:
        path = os.path.join(current_app.config['DATA_DIR'], filename)
        with open(path, encoding='utf-8') as f:
            return json.load(f)

    def _find_relevant_characters(self, query: str) -> list:
        characters = self._load_data('characters.json')
        found = []
        for name, info in characters.items():
            if name in query or any(a in query for a in info.get('aliases', [])):
                found.append({'name': name, **info})
        return found[:3]

    def _find_relevant_events(self, query: str) -> list:
        events = self._load_data('events.json')
        found = []
        for event in events:
            if event['name'] in query or any(c in query for c in event['characters']):
                found.append(event)
        return found[:2]

    def build_system_prompt(self, query: str) -> str:
        chars = self._find_relevant_characters(query)
        events = self._find_relevant_events(query)
        
        base = """你是一位专精于《红楼梦》的文学研究专家。你擅长：
1. 分析人物性格、动机和心理
2. 解读人物言行背后的深层原因
3. 梳理事件因果关系和人物关系变化
4. 结合原文语境进行考证式分析
回答时请标注相关章回，分析人物行为时结合其性格、处境和利益关系。"""
        
        if chars:
            char_info = '\n'.join([
                f"- {c['name']}（{c.get('family','')}/{c.get('role','')}）：{c.get('personality','')}；命运：{c.get('fate','')}"
                for c in chars
            ])
            base += f"\n\n【相关人物】\n{char_info}"
        
        if events:
            event_info = '\n'.join([
                f"- 第{e['chapter']}回《{e['name']}》：{e['description']}；起因：{e['cause']}；影响：{e['consequence']}"
                for e in events
            ])
            base += f"\n\n【相关事件】\n{event_info}"
        
        return base

    def build_rag_context(self, query: str) -> str:
        results = self.rag.search(query, top_k=3)
        if not results:
            return ''
        parts = [f"【历史会话知识库 - 相关片段】"]
        for r in results:
            parts.append(f"- {r['text']}")
        return '\n'.join(parts)

    def build_history(self, session_id: int) -> list:
        messages = Message.query.filter_by(session_id=session_id)\
            .order_by(Message.created_at.desc())\
            .limit(RECENT_MESSAGES_LIMIT).all()
        messages.reverse()
        return [{'role': m.role, 'content': m.content} for m in messages]

    def build(self, session_id: int, query: str) -> tuple:
        """返回 (system_prompt, history_messages)"""
        system = self.build_system_prompt(query)
        rag_ctx = self.build_rag_context(query)
        if rag_ctx:
            system += f'\n\n{rag_ctx}'
        history = self.build_history(session_id)
        return system, history
```

**Step 3: Commit**

```bash
git add app/services/summary_service.py app/services/context_builder.py
git commit -m "feat: summary service and context builder (RAG + graph data injection)"
```

---

## Task 8: Main / Graph / Settings Blueprints

**Files:**
- Create: `app/blueprints/main.py`
- Create: `app/blueprints/graph.py`
- Create: `app/blueprints/settings.py`
- Create: `tests/test_blueprints.py`

**Step 1: 创建 app/blueprints/main.py**

```python
from flask import Blueprint, render_template

main_bp = Blueprint('main', __name__)

@main_bp.route('/')
def index():
    return render_template('index.html')

@main_bp.route('/settings')
def settings():
    return render_template('settings.html')
```

**Step 2: 创建 app/blueprints/graph.py**

```python
import json
import os
from flask import Blueprint, jsonify, current_app

graph_bp = Blueprint('graph', __name__)

def load(filename):
    path = os.path.join(current_app.config['DATA_DIR'], filename)
    with open(path, encoding='utf-8') as f:
        return json.load(f)

@graph_bp.route('/data')
def graph_data():
    characters = load('characters.json')
    relations = load('relations.json')
    nodes = [
        {'id': name, 'family': info['family'], 'role': info['role'],
         'importance': info.get('importance', 50), 'fate': info.get('fate', '')}
        for name, info in characters.items()
    ]
    links = [
        {'source': r['source'], 'target': r['target'],
         'type': r['type'], 'subtype': r.get('subtype', ''),
         'strength': r['strength'], 'description': r.get('description', '')}
        for r in relations
    ]
    return jsonify({'nodes': nodes, 'links': links})

@graph_bp.route('/character/<name>')
def character_detail(name):
    characters = load('characters.json')
    relations = load('relations.json')
    events = load('events.json')
    char = characters.get(name)
    if not char:
        return jsonify({'error': '人物不存在'}), 404
    related = [r for r in relations if r['source'] == name or r['target'] == name]
    char_events = [e for e in events if name in e['characters']]
    return jsonify({'name': name, 'info': char, 'relations': related, 'events': char_events})

@graph_bp.route('/event/<event_id>')
def event_detail(event_id):
    events = load('events.json')
    event = next((e for e in events if e['id'] == event_id), None)
    if not event:
        return jsonify({'error': '事件不存在'}), 404
    return jsonify(event)
```

**Step 3: 创建 app/blueprints/settings.py**

```python
import json
from flask import Blueprint, request, jsonify
from app.services.settings_service import SettingsService

settings_bp = Blueprint('settings', __name__)

@settings_bp.route('', methods=['GET'])
def get_settings():
    svc = SettingsService()
    return jsonify(svc.get_all_config())

@settings_bp.route('', methods=['POST'])
def save_settings():
    svc = SettingsService()
    data = request.get_json()
    
    if 'api_key' in data and data['api_key'] and '●' not in data['api_key']:
        svc.set('api_key', data['api_key'])
    
    if 'models' in data:
        svc.set_plain('models', json.dumps(data['models'], ensure_ascii=False))
    
    if 'active_model' in data:
        svc.set_plain('active_model', data['active_model'])
    
    return jsonify({'success': True, 'config': svc.get_all_config()})
```

**Step 4: 写测试**

```python
# tests/test_blueprints.py
def test_graph_data(client):
    resp = client.get('/api/graph/data')
    assert resp.status_code == 200
    data = resp.get_json()
    assert 'nodes' in data and 'links' in data
    assert len(data['nodes']) > 0

def test_character_detail(client):
    resp = client.get('/api/graph/character/贾宝玉')
    assert resp.status_code == 200
    data = resp.get_json()
    assert data['name'] == '贾宝玉'
    assert 'relations' in data

def test_settings_get(client):
    resp = client.get('/api/settings')
    assert resp.status_code == 200
    data = resp.get_json()
    assert 'models' in data
    assert 'active_model' in data

def test_settings_save_model(client):
    resp = client.post('/api/settings', json={'active_model': 'openai/gpt-5.4'})
    assert resp.status_code == 200
    assert resp.get_json()['success'] is True
```

**Step 5: 运行测试**

```bash
pytest tests/test_blueprints.py -v
# Expected: 4 passed
```

**Step 6: Commit**

```bash
git add app/blueprints/ tests/test_blueprints.py
git commit -m "feat: main, graph, settings blueprints with tests"
```

---

## Task 9: Sessions Blueprint（会话管理 + 批量删除/导出）

**Files:**
- Create: `app/blueprints/sessions.py`

**Step 1: 创建 app/blueprints/sessions.py**

```python
import json
from datetime import datetime
from flask import Blueprint, request, jsonify, Response
from app import db
from app.models import Session, Message, SessionSummary
from app.services.rag_service import RAGService

sessions_bp = Blueprint('sessions', __name__)

@sessions_bp.route('', methods=['GET'])
def list_sessions():
    q = request.args.get('q', '')
    query = Session.query.order_by(Session.updated_at.desc())
    if q:
        query = query.filter(Session.title.contains(q))
    sessions = query.all()
    return jsonify([s.to_dict() for s in sessions])

@sessions_bp.route('', methods=['POST'])
def create_session():
    data = request.get_json() or {}
    s = Session(title=data.get('title', '新会话'))
    db.session.add(s)
    db.session.commit()
    return jsonify(s.to_dict()), 201

@sessions_bp.route('/<int:session_id>', methods=['GET'])
def get_session(session_id):
    s = Session.query.get_or_404(session_id)
    messages = [m.to_dict() for m in s.messages]
    return jsonify({**s.to_dict(), 'messages': messages})

@sessions_bp.route('/<int:session_id>', methods=['PATCH'])
def update_session(session_id):
    s = Session.query.get_or_404(session_id)
    data = request.get_json() or {}
    if 'title' in data:
        s.title = data['title']
    db.session.commit()
    return jsonify(s.to_dict())

@sessions_bp.route('/batch-delete', methods=['POST'])
def batch_delete():
    data = request.get_json() or {}
    session_ids = data.get('ids', [])
    if not session_ids:
        return jsonify({'error': '未提供 ID'}), 400
    
    rag = RAGService()
    summaries = SessionSummary.query.filter(
        SessionSummary.session_id.in_(session_ids)
    ).all()
    if summaries:
        rag.delete_summaries([str(s.id) for s in summaries])
    
    Session.query.filter(Session.id.in_(session_ids)).delete(synchronize_session=False)
    db.session.commit()
    return jsonify({'deleted': len(session_ids)})

@sessions_bp.route('/export', methods=['POST'])
def export_sessions():
    data = request.get_json() or {}
    session_ids = data.get('ids', [])
    fmt = data.get('format', 'json')  # json / markdown
    
    sessions = Session.query.filter(Session.id.in_(session_ids)).all()
    
    if fmt == 'markdown':
        lines = []
        for s in sessions:
            lines.append(f"# {s.title}\n**时间：** {s.created_at.strftime('%Y-%m-%d %H:%M')}\n")
            for m in s.messages:
                prefix = '**用户：**' if m.role == 'user' else '**AI：**'
                lines.append(f"{prefix} {m.content}\n")
            lines.append('---\n')
        content = '\n'.join(lines)
        return Response(
            content,
            mimetype='text/markdown',
            headers={'Content-Disposition': 'attachment; filename=hlm_sessions.md'}
        )
    else:
        result = []
        for s in sessions:
            result.append({
                'id': s.id, 'title': s.title,
                'created_at': s.created_at.isoformat(),
                'messages': [m.to_dict() for m in s.messages]
            })
        return Response(
            json.dumps(result, ensure_ascii=False, indent=2),
            mimetype='application/json',
            headers={'Content-Disposition': 'attachment; filename=hlm_sessions.json'}
        )
```

**Step 2: 写测试**

```python
# tests/test_sessions.py
def test_create_and_list(client):
    client.post('/api/sessions', json={'title': '测试会话'})
    resp = client.get('/api/sessions')
    assert resp.status_code == 200
    sessions = resp.get_json()
    assert any(s['title'] == '测试会话' for s in sessions)

def test_batch_delete(client):
    r1 = client.post('/api/sessions', json={'title': 'Del1'}).get_json()
    r2 = client.post('/api/sessions', json={'title': 'Del2'}).get_json()
    resp = client.post('/api/sessions/batch-delete', json={'ids': [r1['id'], r2['id']]})
    assert resp.status_code == 200
    assert resp.get_json()['deleted'] == 2
    remaining = client.get('/api/sessions').get_json()
    ids = [s['id'] for s in remaining]
    assert r1['id'] not in ids
```

**Step 3: 运行测试**

```bash
pytest tests/test_sessions.py -v
# Expected: 2 passed
```

**Step 4: Commit**

```bash
git add app/blueprints/sessions.py tests/test_sessions.py
git commit -m "feat: sessions blueprint with batch delete, export, and RAG cleanup"
```

---

## Task 10: Chat Blueprint（SSE 流式对话）

**Files:**
- Create: `app/blueprints/chat.py`

**Step 1: 创建 app/blueprints/chat.py**

```python
import json
from flask import Blueprint, request, jsonify, Response, stream_with_context
from app import db
from app.models import Session, Message
from app.services.ai_service import AIService
from app.services.context_builder import ContextBuilder
from app.services.summary_service import SummaryService

chat_bp = Blueprint('chat', __name__)

@chat_bp.route('/stream', methods=['POST'])
def stream_chat():
    data = request.get_json()
    session_id = data.get('session_id')
    user_input = data.get('message', '').strip()
    
    if not user_input:
        return jsonify({'error': '消息不能为空'}), 400
    
    session = Session.query.get_or_404(session_id)
    
    # 保存用户消息
    user_msg = Message(session_id=session_id, role='user', content=user_input)
    db.session.add(user_msg)
    db.session.commit()
    
    # 更新会话标题（如果是第一条消息）
    if len(session.messages) == 1 and session.title == '新会话':
        session.title = user_input[:30] + ('...' if len(user_input) > 30 else '')
        db.session.commit()
    
    def generate():
        builder = ContextBuilder()
        ai = AIService()
        
        try:
            system, history = builder.build(session_id, user_input)
            messages = ai.build_messages(system, history[:-1], user_input)  # 排除刚保存的用户消息（已在 messages 中）
            
            full_response = ''
            for chunk in ai.stream(messages):
                full_response += chunk
                yield f"data: {json.dumps({'content': chunk}, ensure_ascii=False)}\n\n"
            
            # 保存 AI 回答
            ai_msg = Message(session_id=session_id, role='assistant', content=full_response)
            db.session.add(ai_msg)
            db.session.commit()
            
            # 检查是否需要摘要
            svc = SummaryService()
            if svc.should_summarize(session_id):
                svc.generate_summary(session_id)
            
            yield f"data: {json.dumps({'done': True, 'session_id': session_id})}\n\n"
        
        except ValueError as e:
            yield f"data: {json.dumps({'error': str(e)})}\n\n"
        except Exception as e:
            yield f"data: {json.dumps({'error': f'服务异常: {str(e)}' })}\n\n"
    
    return Response(
        stream_with_context(generate()),
        mimetype='text/event-stream',
        headers={
            'Cache-Control': 'no-cache',
            'X-Accel-Buffering': 'no'
        }
    )
```

**Step 2: Commit**

```bash
git add app/blueprints/chat.py
git commit -m "feat: chat blueprint with SSE streaming and auto-summarization"
```

---

## Task 11: 古典风 CSS + 基础 HTML 模板

**Files:**
- Create: `app/templates/base.html`
- Create: `app/static/css/style.css`

**Step 1: 创建 app/static/css/style.css**

```css
@import url('https://fonts.googleapis.com/css2?family=Noto+Serif+SC:wght@300;400;500;700&display=swap');

:root {
  --bg-primary: #1a0a00;
  --bg-secondary: #2d1500;
  --bg-card: #261100;
  --accent-red: #c0392b;
  --accent-red-light: #e74c3c;
  --accent-gold: #d4a017;
  --accent-gold-light: #f0c040;
  --text-main: #f5e6c8;
  --text-muted: #a08060;
  --border: #5a3010;
  --border-light: #7a4020;
  --shadow: rgba(0,0,0,0.6);
}

* { box-sizing: border-box; margin: 0; padding: 0; }

body {
  font-family: 'Noto Serif SC', 'STSong', serif;
  background: var(--bg-primary);
  color: var(--text-main);
  height: 100vh;
  overflow: hidden;
}

/* ── 三栏布局 ────────────────────────── */
.app-container {
  display: grid;
  grid-template-columns: 260px 1fr 360px;
  grid-template-rows: 48px 1fr;
  height: 100vh;
}

/* ── 顶栏 ────────────────────────────── */
.topbar {
  grid-column: 1 / -1;
  background: var(--bg-secondary);
  border-bottom: 1px solid var(--border);
  display: flex;
  align-items: center;
  padding: 0 20px;
  gap: 16px;
}

.topbar .logo {
  color: var(--accent-red);
  font-size: 18px;
  font-weight: 700;
  letter-spacing: 4px;
  text-shadow: 0 0 20px rgba(192,57,43,0.5);
}

.topbar .subtitle {
  color: var(--text-muted);
  font-size: 12px;
  letter-spacing: 2px;
}

.topbar .settings-btn {
  margin-left: auto;
  background: none;
  border: 1px solid var(--border);
  color: var(--text-muted);
  padding: 4px 12px;
  border-radius: 4px;
  cursor: pointer;
  font-size: 13px;
  transition: all 0.2s;
}

.topbar .settings-btn:hover {
  border-color: var(--accent-gold);
  color: var(--accent-gold);
}

/* ── 左侧会话列表 ──────────────────── */
.sidebar {
  background: var(--bg-secondary);
  border-right: 1px solid var(--border);
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.sidebar-header {
  padding: 12px;
  border-bottom: 1px solid var(--border);
  display: flex;
  gap: 8px;
}

.btn-new {
  flex: 1;
  background: var(--accent-red);
  color: var(--text-main);
  border: none;
  padding: 8px;
  border-radius: 4px;
  cursor: pointer;
  font-family: inherit;
  font-size: 13px;
  transition: background 0.2s;
}

.btn-new:hover { background: var(--accent-red-light); }

.btn-batch {
  background: none;
  border: 1px solid var(--border);
  color: var(--text-muted);
  padding: 8px 10px;
  border-radius: 4px;
  cursor: pointer;
  font-size: 12px;
  transition: all 0.2s;
}

.btn-batch:hover { border-color: var(--accent-gold); color: var(--accent-gold); }

.batch-actions {
  display: none;
  padding: 8px 12px;
  gap: 6px;
  border-bottom: 1px solid var(--border);
}

.batch-actions.visible { display: flex; }

.btn-delete-sel, .btn-export-sel {
  flex: 1;
  padding: 6px;
  border-radius: 4px;
  cursor: pointer;
  font-size: 12px;
  border: none;
  font-family: inherit;
}

.btn-delete-sel { background: #5a1010; color: var(--accent-red-light); }
.btn-export-sel { background: var(--bg-card); color: var(--accent-gold); border: 1px solid var(--border); }

.session-list {
  flex: 1;
  overflow-y: auto;
  padding: 4px 0;
}

.session-list::-webkit-scrollbar { width: 4px; }
.session-list::-webkit-scrollbar-track { background: var(--bg-primary); }
.session-list::-webkit-scrollbar-thumb { background: var(--border); border-radius: 2px; }

.session-item {
  display: flex;
  align-items: center;
  padding: 10px 12px;
  cursor: pointer;
  border-left: 3px solid transparent;
  transition: all 0.15s;
  gap: 8px;
}

.session-item:hover { background: var(--bg-card); }
.session-item.active {
  background: var(--bg-card);
  border-left-color: var(--accent-red);
}

.session-item .check {
  display: none;
  width: 16px; height: 16px;
  border: 1px solid var(--border);
  border-radius: 3px;
  flex-shrink: 0;
  background: var(--bg-primary);
  cursor: pointer;
}

.batch-mode .session-item .check { display: flex; align-items: center; justify-content: center; }
.session-item .check.checked { background: var(--accent-red); border-color: var(--accent-red); }
.session-item .check.checked::after { content: '✓'; color: white; font-size: 11px; }

.session-title {
  flex: 1;
  font-size: 13px;
  color: var(--text-main);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.session-date {
  font-size: 11px;
  color: var(--text-muted);
  flex-shrink: 0;
}

/* ── 中间对话区 ───────────────────── */
.chat-area {
  display: flex;
  flex-direction: column;
  background: var(--bg-primary);
  overflow: hidden;
}

.chat-messages {
  flex: 1;
  overflow-y: auto;
  padding: 20px;
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.chat-messages::-webkit-scrollbar { width: 4px; }
.chat-messages::-webkit-scrollbar-track { background: transparent; }
.chat-messages::-webkit-scrollbar-thumb { background: var(--border); border-radius: 2px; }

.msg { display: flex; gap: 12px; max-width: 85%; }
.msg.user { align-self: flex-end; flex-direction: row-reverse; }
.msg.assistant { align-self: flex-start; }

.msg-avatar {
  width: 32px; height: 32px;
  border-radius: 50%;
  display: flex; align-items: center; justify-content: center;
  font-size: 14px; flex-shrink: 0;
}

.msg.user .msg-avatar { background: var(--accent-red); }
.msg.assistant .msg-avatar { background: var(--bg-secondary); border: 1px solid var(--border); }

.msg-bubble {
  padding: 12px 16px;
  border-radius: 12px;
  font-size: 14px;
  line-height: 1.8;
}

.msg.user .msg-bubble {
  background: var(--accent-red);
  color: var(--text-main);
  border-bottom-right-radius: 4px;
}

.msg.assistant .msg-bubble {
  background: var(--bg-card);
  border: 1px solid var(--border);
  border-bottom-left-radius: 4px;
  color: var(--text-main);
}

.chat-input-area {
  padding: 16px 20px;
  border-top: 1px solid var(--border);
  background: var(--bg-secondary);
  display: flex;
  gap: 12px;
  align-items: flex-end;
}

.chat-input {
  flex: 1;
  background: var(--bg-card);
  border: 1px solid var(--border);
  border-radius: 8px;
  color: var(--text-main);
  padding: 12px 16px;
  font-family: inherit;
  font-size: 14px;
  resize: none;
  min-height: 48px;
  max-height: 120px;
  outline: none;
  transition: border-color 0.2s;
}

.chat-input:focus { border-color: var(--accent-red); }
.chat-input::placeholder { color: var(--text-muted); }

.btn-send {
  background: var(--accent-red);
  border: none;
  color: var(--text-main);
  padding: 12px 20px;
  border-radius: 8px;
  cursor: pointer;
  font-family: inherit;
  font-size: 14px;
  transition: background 0.2s;
  height: 48px;
}

.btn-send:hover { background: var(--accent-red-light); }
.btn-send:disabled { opacity: 0.5; cursor: not-allowed; }

.welcome-msg {
  text-align: center;
  color: var(--text-muted);
  margin: auto;
  padding: 40px;
}

.welcome-msg h2 { color: var(--accent-red); font-size: 22px; margin-bottom: 12px; letter-spacing: 4px; }
.welcome-msg p { font-size: 13px; line-height: 2; }

/* ── 右侧图谱 ─────────────────────── */
.graph-panel {
  background: var(--bg-secondary);
  border-left: 1px solid var(--border);
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.graph-header {
  padding: 10px 14px;
  border-bottom: 1px solid var(--border);
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.graph-header h3 { font-size: 13px; color: var(--accent-gold); flex: 1; }

.filter-btn {
  background: none;
  border: 1px solid var(--border);
  color: var(--text-muted);
  padding: 3px 8px;
  border-radius: 3px;
  cursor: pointer;
  font-size: 11px;
  transition: all 0.15s;
}

.filter-btn.active, .filter-btn:hover {
  border-color: var(--accent-gold);
  color: var(--accent-gold);
}

#graph-svg {
  flex: 1;
  width: 100%;
}

.graph-tooltip {
  position: fixed;
  background: var(--bg-card);
  border: 1px solid var(--accent-gold);
  color: var(--text-main);
  padding: 8px 12px;
  border-radius: 6px;
  font-size: 12px;
  pointer-events: none;
  display: none;
  z-index: 1000;
  max-width: 200px;
  line-height: 1.6;
}

/* ── 设置页 ──────────────────────── */
.settings-overlay {
  display: none;
  position: fixed;
  inset: 0;
  background: rgba(0,0,0,0.8);
  z-index: 500;
  justify-content: center;
  align-items: center;
}

.settings-overlay.open { display: flex; }

.settings-modal {
  background: var(--bg-secondary);
  border: 1px solid var(--border);
  border-radius: 12px;
  padding: 32px;
  width: 480px;
  max-height: 80vh;
  overflow-y: auto;
}

.settings-modal h2 { color: var(--accent-gold); margin-bottom: 24px; letter-spacing: 3px; }

.form-group { margin-bottom: 20px; }
.form-group label { display: block; font-size: 13px; color: var(--text-muted); margin-bottom: 6px; }

.form-input {
  width: 100%;
  background: var(--bg-card);
  border: 1px solid var(--border);
  border-radius: 6px;
  color: var(--text-main);
  padding: 10px 14px;
  font-family: inherit;
  font-size: 14px;
  outline: none;
  transition: border-color 0.2s;
}

.form-input:focus { border-color: var(--accent-red); }

.model-list { display: flex; flex-direction: column; gap: 6px; }

.model-item {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 12px;
  background: var(--bg-card);
  border: 1px solid var(--border);
  border-radius: 6px;
  cursor: pointer;
  transition: all 0.15s;
}

.model-item.selected { border-color: var(--accent-red); }
.model-item .model-name { flex: 1; font-size: 13px; }
.model-item .radio { width: 14px; height: 14px; border-radius: 50%; border: 2px solid var(--border); flex-shrink: 0; }
.model-item.selected .radio { border-color: var(--accent-red); background: var(--accent-red); }

.btn-add-model {
  background: none;
  border: 1px dashed var(--border);
  color: var(--text-muted);
  padding: 8px;
  border-radius: 6px;
  width: 100%;
  cursor: pointer;
  font-family: inherit;
  font-size: 13px;
  margin-top: 6px;
  transition: all 0.15s;
}

.btn-add-model:hover { border-color: var(--accent-gold); color: var(--accent-gold); }

.btn-save {
  background: var(--accent-red);
  border: none;
  color: white;
  padding: 12px 24px;
  border-radius: 6px;
  cursor: pointer;
  font-family: inherit;
  font-size: 14px;
  width: 100%;
  margin-top: 8px;
  transition: background 0.2s;
}

.btn-save:hover { background: var(--accent-red-light); }

.node-label { font-size: 10px; fill: var(--text-main); font-family: 'Noto Serif SC', serif; pointer-events: none; }
```

**Step 2: 创建 app/templates/base.html**

```html
<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>红楼梦人物分析</title>
  <link rel="stylesheet" href="{{ url_for('static', filename='css/style.css') }}">
</head>
<body>
{% block body %}{% endblock %}
<div class="graph-tooltip" id="graph-tooltip"></div>
</body>
</html>
```

**Step 3: Commit**

```bash
git add app/static/css/style.css app/templates/base.html
git commit -m "feat: classical Chinese UI - CSS design system"
```

---

## Task 12: 主页 HTML（三栏布局）

**Files:**
- Create: `app/templates/index.html`

**Step 1: 创建 app/templates/index.html**

```html
{% extends 'base.html' %}
{% block body %}
<div class="app-container">
  <!-- 顶栏 -->
  <header class="topbar">
    <span class="logo">红　楼　梦</span>
    <span class="subtitle">人物与事件分析系统</span>
    <button class="settings-btn" onclick="openSettings()">⚙ 设置</button>
  </header>

  <!-- 左：会话列表 -->
  <aside class="sidebar">
    <div class="sidebar-header">
      <button class="btn-new" onclick="newSession()">＋ 新会话</button>
      <button class="btn-batch" id="batchToggle" onclick="toggleBatch()">批量</button>
    </div>
    <div class="batch-actions" id="batchActions">
      <button class="btn-delete-sel" onclick="batchDelete()">删除选中</button>
      <button class="btn-export-sel" onclick="batchExport('json')">导出 JSON</button>
      <button class="btn-export-sel" onclick="batchExport('markdown')">导出 MD</button>
    </div>
    <div class="session-list" id="sessionList"></div>
  </aside>

  <!-- 中：对话区 -->
  <main class="chat-area">
    <div class="chat-messages" id="chatMessages">
      <div class="welcome-msg" id="welcomeMsg">
        <h2>红　楼　梦</h2>
        <p>选择或新建一个会话<br>探索人物命运与事件因果</p>
      </div>
    </div>
    <div class="chat-input-area">
      <textarea class="chat-input" id="chatInput"
        placeholder="询问人物、事件、关系……（Enter 发送，Shift+Enter 换行）"
        rows="1" onkeydown="handleKey(event)" oninput="autoResize(this)"></textarea>
      <button class="btn-send" id="sendBtn" onclick="sendMessage()">发送</button>
    </div>
  </main>

  <!-- 右：图谱 -->
  <aside class="graph-panel">
    <div class="graph-header">
      <h3>人物关系图谱</h3>
      <button class="filter-btn active" data-filter="all" onclick="filterGraph('all', this)">全部</button>
      <button class="filter-btn" data-filter="贾府" onclick="filterGraph('贾府', this)">贾府</button>
      <button class="filter-btn" data-filter="恋人" onclick="filterGraph('恋人', this)">爱情</button>
      <button class="filter-btn" data-filter="亲情" onclick="filterGraph('亲情', this)">亲情</button>
    </div>
    <svg id="graph-svg"></svg>
  </aside>
</div>

<!-- 设置弹窗 -->
<div class="settings-overlay" id="settingsOverlay" onclick="handleOverlayClick(event)">
  <div class="settings-modal">
    <h2>系　统　设　置</h2>
    <div class="form-group">
      <label>API Key（ZenMux）</label>
      <input type="password" class="form-input" id="apiKeyInput" placeholder="输入 API Key">
      <small id="keyHint" style="color:var(--text-muted);font-size:12px;margin-top:4px;display:block"></small>
    </div>
    <div class="form-group">
      <label>选择模型</label>
      <div class="model-list" id="modelList"></div>
      <button class="btn-add-model" onclick="addModel()">＋ 添加模型</button>
    </div>
    <button class="btn-save" onclick="saveSettings()">保存设置</button>
  </div>
</div>

<script src="https://d3js.org/d3.v7.min.js"></script>
<script src="{{ url_for('static', filename='js/graph.js') }}"></script>
<script src="{{ url_for('static', filename='js/chat.js') }}"></script>
<script src="{{ url_for('static', filename='js/settings.js') }}"></script>
{% endblock %}
```

**Step 2: Commit**

```bash
git add app/templates/index.html
git commit -m "feat: main page three-column layout with classical style"
```

---

## Task 13: D3.js 交互图谱

**Files:**
- Create: `app/static/js/graph.js`

**Step 1: 创建 app/static/js/graph.js**

```javascript
let graphData = { nodes: [], links: [] };
let simulation, svg, link, node, label;
let activeFilter = 'all';
let highlightedNodes = new Set();

const COLOR_MAP = {
  '恋人': '#c0392b', '爱情': '#c0392b',
  '夫妻': '#e74c3c', '婚姻': '#e74c3c',
  '亲情': '#d4a017', '祖孙': '#d4a017', '父子': '#d4a017',
  '兄妹': '#d4a017', '孙媳': '#d4a017',
  '友情': '#27ae60', '友人': '#27ae60',
  '主仆': '#7f8c8d', '情谊': '#7f8c8d',
  '竞争': '#2c3e50', '情敌': '#8e44ad',
  'default': '#5a3010'
};

async function initGraph() {
  const resp = await fetch('/api/graph/data');
  graphData = await resp.json();
  renderGraph(graphData.nodes, graphData.links);
}

function renderGraph(nodes, links) {
  const container = document.getElementById('graph-svg');
  const W = container.clientWidth || 360;
  const H = container.clientHeight || 500;

  d3.select('#graph-svg').selectAll('*').remove();
  svg = d3.select('#graph-svg')
    .attr('width', W).attr('height', H);

  const g = svg.append('g');

  svg.call(d3.zoom()
    .scaleExtent([0.3, 3])
    .on('zoom', e => g.attr('transform', e.transform))
  );

  // Arrow markers
  const defs = svg.append('defs');
  Object.entries(COLOR_MAP).forEach(([key, color]) => {
    defs.append('marker')
      .attr('id', `arrow-${key}`)
      .attr('viewBox', '0 -5 10 10')
      .attr('refX', 20).attr('refY', 0)
      .attr('markerWidth', 6).attr('markerHeight', 6)
      .attr('orient', 'auto')
      .append('path')
      .attr('d', 'M0,-5L10,0L0,5')
      .attr('fill', color);
  });

  simulation = d3.forceSimulation(nodes)
    .force('link', d3.forceLink(links).id(d => d.id).distance(80).strength(0.5))
    .force('charge', d3.forceManyBody().strength(-200))
    .force('center', d3.forceCenter(W / 2, H / 2))
    .force('collision', d3.forceCollide(30));

  link = g.append('g').selectAll('line')
    .data(links).join('line')
    .attr('stroke', d => COLOR_MAP[d.subtype] || COLOR_MAP[d.type] || COLOR_MAP.default)
    .attr('stroke-width', d => Math.max(1, d.strength / 4))
    .attr('stroke-opacity', 0.7)
    .attr('marker-end', d => `url(#arrow-${d.subtype || d.type || 'default'})`)
    .on('mouseover', showLinkTooltip)
    .on('mouseout', hideTooltip);

  node = g.append('g').selectAll('circle')
    .data(nodes).join('circle')
    .attr('r', d => Math.max(8, Math.sqrt(d.importance || 50) * 1.2))
    .attr('fill', d => d.family === '贾府' ? '#8b1a1a' : '#5a3010')
    .attr('stroke', '#d4a017')
    .attr('stroke-width', 1.5)
    .attr('cursor', 'pointer')
    .on('click', onNodeClick)
    .on('mouseover', showNodeTooltip)
    .on('mouseout', hideTooltip)
    .call(d3.drag()
      .on('start', dragStart)
      .on('drag', dragged)
      .on('end', dragEnd)
    );

  label = g.append('g').selectAll('text')
    .data(nodes).join('text')
    .attr('class', 'node-label')
    .attr('text-anchor', 'middle')
    .attr('dy', d => -(Math.max(8, Math.sqrt(d.importance || 50) * 1.2) + 4))
    .text(d => d.id);

  simulation.on('tick', () => {
    link
      .attr('x1', d => d.source.x).attr('y1', d => d.source.y)
      .attr('x2', d => d.target.x).attr('y2', d => d.target.y);
    node.attr('cx', d => d.x).attr('cy', d => d.y);
    label.attr('x', d => d.x).attr('y', d => d.y);
  });
}

function filterGraph(filter, btn) {
  activeFilter = filter;
  document.querySelectorAll('.filter-btn').forEach(b => b.classList.remove('active'));
  btn.classList.add('active');

  if (filter === 'all') {
    node.attr('opacity', 1);
    link.attr('opacity', 0.7);
    label.attr('opacity', 1);
    return;
  }

  const visible = new Set();
  graphData.nodes.forEach(n => {
    if (n.family && n.family.includes(filter)) visible.add(n.id);
  });
  graphData.links.forEach(l => {
    const sid = typeof l.source === 'object' ? l.source.id : l.source;
    const tid = typeof l.target === 'object' ? l.target.id : l.target;
    if (l.type === filter || l.subtype === filter) {
      visible.add(sid); visible.add(tid);
    }
  });

  node.attr('opacity', d => visible.has(d.id) ? 1 : 0.15);
  label.attr('opacity', d => visible.has(d.id) ? 1 : 0.1);
  link.attr('opacity', d => {
    const sid = typeof d.source === 'object' ? d.source.id : d.source;
    const tid = typeof d.target === 'object' ? d.target.id : d.target;
    return (visible.has(sid) && visible.has(tid)) ? 0.7 : 0.05;
  });
}

function highlightCharacter(name) {
  if (!node) return;
  node.attr('stroke', d => d.id === name ? '#f0c040' : '#d4a017')
      .attr('stroke-width', d => d.id === name ? 3 : 1.5);
  setTimeout(() => {
    node.attr('stroke', '#d4a017').attr('stroke-width', 1.5);
  }, 3000);
}

function onNodeClick(event, d) {
  window.startChatWithCharacter(d.id);
}

function showNodeTooltip(event, d) {
  const tip = document.getElementById('graph-tooltip');
  tip.innerHTML = `<strong>${d.id}</strong><br>${d.family} · ${d.role}<br><em style="color:#a08060">${d.fate || ''}</em>`;
  tip.style.display = 'block';
  tip.style.left = (event.clientX + 12) + 'px';
  tip.style.top = (event.clientY - 10) + 'px';
}

function showLinkTooltip(event, d) {
  const sid = typeof d.source === 'object' ? d.source.id : d.source;
  const tid = typeof d.target === 'object' ? d.target.id : d.target;
  const tip = document.getElementById('graph-tooltip');
  tip.innerHTML = `<strong>${sid} → ${tid}</strong><br>${d.type}（${d.subtype || ''}）<br><em style="color:#a08060;font-size:11px">${d.description || ''}</em>`;
  tip.style.display = 'block';
  tip.style.left = (event.clientX + 12) + 'px';
  tip.style.top = (event.clientY - 10) + 'px';
}

function hideTooltip() {
  document.getElementById('graph-tooltip').style.display = 'none';
}

function dragStart(event, d) {
  if (!event.active) simulation.alphaTarget(0.3).restart();
  d.fx = d.x; d.fy = d.y;
}
function dragged(event, d) { d.fx = event.x; d.fy = event.y; }
function dragEnd(event, d) {
  if (!event.active) simulation.alphaTarget(0);
  d.fx = null; d.fy = null;
}

window.addEventListener('load', initGraph);
window.addEventListener('resize', () => { initGraph(); });
```

**Step 2: Commit**

```bash
git add app/static/js/graph.js
git commit -m "feat: D3.js force-directed graph with filter, highlight, and tooltip"
```

---

## Task 14: Chat JS（SSE + 会话管理 UI）

**Files:**
- Create: `app/static/js/chat.js`

**Step 1: 创建 app/static/js/chat.js**

```javascript
let currentSessionId = null;
let isBatchMode = false;
let selectedIds = new Set();
let isStreaming = false;

async function loadSessions() {
  const resp = await fetch('/api/sessions');
  const sessions = await resp.json();
  const list = document.getElementById('sessionList');
  list.innerHTML = '';
  sessions.forEach(s => {
    const item = document.createElement('div');
    item.className = 'session-item' + (s.id === currentSessionId ? ' active' : '');
    item.dataset.id = s.id;
    const date = new Date(s.updated_at).toLocaleDateString('zh-CN', {month:'short', day:'numeric'});
    item.innerHTML = `
      <div class="check ${selectedIds.has(s.id) ? 'checked' : ''}" onclick="toggleSelect(event, ${s.id})"></div>
      <span class="session-title">${s.title}</span>
      <span class="session-date">${date}</span>`;
    item.addEventListener('click', (e) => {
      if (!e.target.classList.contains('check')) loadSession(s.id);
    });
    list.appendChild(item);
  });
}

async function loadSession(id) {
  currentSessionId = id;
  const resp = await fetch(`/api/sessions/${id}`);
  const data = await resp.json();
  renderMessages(data.messages);
  document.querySelectorAll('.session-item').forEach(el => {
    el.classList.toggle('active', parseInt(el.dataset.id) === id);
  });
  document.getElementById('welcomeMsg') && (document.getElementById('welcomeMsg').style.display = 'none');
}

function renderMessages(messages) {
  const container = document.getElementById('chatMessages');
  container.innerHTML = '';
  messages.forEach(m => appendMessage(m.role, m.content, false));
  container.scrollTop = container.scrollHeight;
}

function appendMessage(role, content, scroll = true) {
  const welcomeMsg = document.getElementById('welcomeMsg');
  if (welcomeMsg) welcomeMsg.remove();

  const container = document.getElementById('chatMessages');
  const div = document.createElement('div');
  div.className = `msg ${role}`;
  div.innerHTML = `
    <div class="msg-avatar">${role === 'user' ? '问' : '答'}</div>
    <div class="msg-bubble">${escapeHtml(content)}</div>`;
  container.appendChild(div);
  if (scroll) container.scrollTop = container.scrollHeight;
  return div.querySelector('.msg-bubble');
}

function escapeHtml(text) {
  return text.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')
             .replace(/\n/g,'<br>');
}

async function newSession() {
  const resp = await fetch('/api/sessions', {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({title: '新会话'})
  });
  const s = await resp.json();
  currentSessionId = s.id;
  document.getElementById('chatMessages').innerHTML = `
    <div class="welcome-msg" id="welcomeMsg">
      <h2>新会话</h2><p>请输入你的问题</p>
    </div>`;
  await loadSessions();
}

async function sendMessage() {
  if (isStreaming) return;
  if (!currentSessionId) { await newSession(); }

  const input = document.getElementById('chatInput');
  const text = input.value.trim();
  if (!text) return;

  input.value = '';
  input.style.height = 'auto';
  isStreaming = true;
  document.getElementById('sendBtn').disabled = true;

  appendMessage('user', text);

  const assistantBubble = appendMessage('assistant', '');
  assistantBubble.innerHTML = '<span style="color:var(--text-muted)">思考中…</span>';

  try {
    const resp = await fetch('/api/chat/stream', {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({session_id: currentSessionId, message: text})
    });

    if (!resp.ok) throw new Error('请求失败');

    const reader = resp.body.getReader();
    const decoder = new TextDecoder();
    let fullText = '';
    assistantBubble.innerHTML = '';

    while (true) {
      const {done, value} = await reader.read();
      if (done) break;
      const raw = decoder.decode(value);
      const lines = raw.split('\n').filter(l => l.startsWith('data: '));
      for (const line of lines) {
        try {
          const data = JSON.parse(line.slice(6));
          if (data.error) {
            assistantBubble.innerHTML = `<span style="color:var(--accent-red)">${data.error}</span>`;
            break;
          }
          if (data.content) {
            fullText += data.content;
            assistantBubble.innerHTML = escapeHtml(fullText);
            document.getElementById('chatMessages').scrollTop = 999999;
            // 检测人物名并高亮图谱
            highlightMentionedChars(data.content);
          }
          if (data.done) {
            await loadSessions();
          }
        } catch(e) {}
      }
    }
  } catch(e) {
    assistantBubble.innerHTML = `<span style="color:var(--accent-red)">连接失败，请检查设置</span>`;
  }

  isStreaming = false;
  document.getElementById('sendBtn').disabled = false;
}

function highlightMentionedChars(text) {
  const chars = ['贾宝玉','林黛玉','薛宝钗','王熙凤','贾母','史湘云','贾探春','晴雯','袭人','妙玉'];
  chars.forEach(name => {
    if (text.includes(name) && typeof highlightCharacter === 'function') {
      highlightCharacter(name);
    }
  });
}

function handleKey(e) {
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    sendMessage();
  }
}

function autoResize(el) {
  el.style.height = 'auto';
  el.style.height = Math.min(el.scrollHeight, 120) + 'px';
}

// 批量操作
function toggleBatch() {
  isBatchMode = !isBatchMode;
  selectedIds.clear();
  document.getElementById('sessionList').classList.toggle('batch-mode', isBatchMode);
  document.getElementById('batchActions').classList.toggle('visible', isBatchMode);
  loadSessions();
}

function toggleSelect(event, id) {
  event.stopPropagation();
  if (selectedIds.has(id)) selectedIds.delete(id);
  else selectedIds.add(id);
  loadSessions();
}

async function batchDelete() {
  if (!selectedIds.size) return alert('请选择会话');
  if (!confirm(`确认删除 ${selectedIds.size} 个会话？此操作将同步清理知识库。`)) return;
  await fetch('/api/sessions/batch-delete', {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({ids: [...selectedIds]})
  });
  if (selectedIds.has(currentSessionId)) {
    currentSessionId = null;
    document.getElementById('chatMessages').innerHTML = '';
  }
  selectedIds.clear();
  toggleBatch();
}

async function batchExport(format) {
  if (!selectedIds.size) return alert('请选择会话');
  const resp = await fetch('/api/sessions/export', {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({ids: [...selectedIds], format})
  });
  const blob = await resp.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `hlm_sessions.${format === 'markdown' ? 'md' : 'json'}`;
  a.click();
  URL.revokeObjectURL(url);
}

window.startChatWithCharacter = async function(name) {
  if (!currentSessionId) await newSession();
  document.getElementById('chatInput').value = `请深入分析《红楼梦》中${name}这个人物：性格特点、命运走向、以及在重要事件中的表现和动机。`;
  sendMessage();
};

window.addEventListener('load', loadSessions);
```

**Step 2: Commit**

```bash
git add app/static/js/chat.js
git commit -m "feat: chat JS with SSE streaming, batch ops, and graph highlight integration"
```

---

## Task 15: Settings JS

**Files:**
- Create: `app/static/js/settings.js`

**Step 1: 创建 app/static/js/settings.js**

```javascript
let configData = {};

async function openSettings() {
  const resp = await fetch('/api/settings');
  configData = await resp.json();
  
  document.getElementById('apiKeyInput').placeholder =
    configData.has_api_key ? configData.api_key_masked : '输入 API Key';
  document.getElementById('apiKeyInput').value = '';
  document.getElementById('keyHint').textContent =
    configData.has_api_key ? `当前 Key：${configData.api_key_masked}` : '尚未设置 API Key';
  
  renderModels(configData.models, configData.active_model);
  document.getElementById('settingsOverlay').classList.add('open');
}

function renderModels(models, active) {
  const list = document.getElementById('modelList');
  list.innerHTML = '';
  models.forEach(m => {
    const item = document.createElement('div');
    item.className = 'model-item' + (m === active ? ' selected' : '');
    item.innerHTML = `
      <div class="radio"></div>
      <span class="model-name">${m}</span>
      <button onclick="removeModel('${m}')" style="background:none;border:none;color:var(--text-muted);cursor:pointer;font-size:16px">×</button>`;
    item.addEventListener('click', (e) => {
      if (e.target.tagName !== 'BUTTON') selectModel(m);
    });
    list.appendChild(item);
  });
}

function selectModel(name) {
  configData.active_model = name;
  renderModels(configData.models, name);
}

function removeModel(name) {
  if (configData.models.length <= 1) return alert('至少保留一个模型');
  configData.models = configData.models.filter(m => m !== name);
  if (configData.active_model === name) configData.active_model = configData.models[0];
  renderModels(configData.models, configData.active_model);
}

function addModel() {
  const name = prompt('输入模型 ID（如 anthropic/claude-opus-4）：');
  if (!name || !name.trim()) return;
  const trimmed = name.trim();
  if (configData.models.includes(trimmed)) return alert('模型已存在');
  configData.models.push(trimmed);
  renderModels(configData.models, configData.active_model);
}

async function saveSettings() {
  const apiKey = document.getElementById('apiKeyInput').value.trim();
  const payload = {
    models: configData.models,
    active_model: configData.active_model
  };
  if (apiKey) payload.api_key = apiKey;
  
  const resp = await fetch('/api/settings', {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify(payload)
  });
  const result = await resp.json();
  if (result.success) {
    alert('设置已保存');
    closeSettings();
  }
}

function closeSettings() {
  document.getElementById('settingsOverlay').classList.remove('open');
}

function handleOverlayClick(e) {
  if (e.target === document.getElementById('settingsOverlay')) closeSettings();
}
```

**Step 2: Commit**

```bash
git add app/static/js/settings.js
git commit -m "feat: settings JS with encrypted API key display and model management"
```

---

## Task 16: 创建空的 blueprints __init__ 文件 + 最终联调

**Files:**
- Create: `app/blueprints/__init__.py`
- Create: `app/services/__init__.py`

**Step 1: 创建空 __init__ 文件**

```bash
touch app/blueprints/__init__.py app/services/__init__.py
```

**Step 2: 运行全部测试**

```bash
pytest tests/ -v
# Expected: All tests passed
```

**Step 3: 启动应用**

```bash
python run.py
# Expected: Running on http://127.0.0.1:5000
```

**Step 4: 验证清单**
- [ ] 访问 http://127.0.0.1:5000 显示古典风三栏布局
- [ ] 右侧人物关系图谱加载，节点可拖拽
- [ ] 点击图谱节点自动发起该人物分析对话
- [ ] 设置页面可输入 API Key，显示遮蔽形式
- [ ] 新建会话，发送消息，AI 流式回答
- [ ] 批量选择会话，删除并确认知识库清理
- [ ] 批量导出 JSON/Markdown

**Step 5: 最终 Commit**

```bash
git add .
git commit -m "feat: complete Red Dream Flask app - classical UI, D3 graph, RAG knowledge base, streaming chat"
```

---

## 依赖总结

```
flask==3.0.3
flask-sqlalchemy==3.1.1
flask-cors==4.0.1
openai==1.30.1
chromadb==0.5.0
sentence-transformers==3.0.1
cryptography==42.0.8
pytest==8.2.0
pytest-flask==1.3.0
```

## 启动命令

```bash
source venv/bin/activate
python scripts/preprocess.py   # 首次运行，初始化数据库和数据
python run.py                  # 启动服务
```
