# 代码与数据：在线展示 / 本地 DeepSeek 问答的边界

## GitHub Pages 在线运行的部分

- 根目录 `index.html`、`app.js`、CSS、`static-data.js`、`static-data.json` 是完整静态站点，不发起任何 `/api/*` 请求。图表使用同源记录作排序、基期差额和走势比较；空白仍是缺失，不改作 0。
- `static-data.js` 在浏览器按所选年份、披露口径与国家计算领域矩阵及跨年度对照；规则与 `code-and-data/server.py` 中的 `matrix()` 和 `analysis()` 对应。`static-data.json` 是**公开文件**，不是服务端私有数据库。
- 来源及限制见 [DATA-SOURCES.md](DATA-SOURCES.md)。所用 CSET 领域标签可重叠，施工不代表 AI 专用建设，用电不是投资额；PCA 投影的邻近不说明金额接近或显著性。

## 仅供代码审阅和本地复现的 DeepSeek 部分

- `code-and-data/` 保留选定版的完整本地前端与 Python `server.py`、`ai_assistant.py`；`data/ai-investment/processed/` 保存相配套的处理后数据和清洗质量报告。它们在 GitHub 上是**可阅读的源码和数据，不是 GitHub Pages 后端**。本地运行：在本仓库根目录执行 `python code-and-data/server.py`，打开 `http://127.0.0.1:8766/`（Python 3.9+）。
- 本地服务读取白名单选点并计算金额、走势和同源对照；DeepSeek 在配置密钥时识别提问类型、挑选已计算证据的编号，不由模型给金额或因果结论。无密钥或接口故障时按本地规则回退；不等于已通过系统性准确率或用户实验。
- **本仓库不包含任何 DeepSeek 密钥。** 若自己复现本地问答，按 `ai_assistant.py` 中的 `DEEPSEEK_API_KEY` 环境变量或本地私有文件方式配置。绝不能把密钥提交到 GitHub；调用第三方 API 会产生费用，并将问题和有限证据发送给该服务。展示网站不读取本地密钥、不调用在线 AI。
- `data/ai-investment/download.py` 和 `clean.py` 公开下载与清洗逻辑；`manifest.json` 列明原始来源 URL、SHA-256 及快照时间。原始数据 ZIP、来源元数据与部分探索性文件**未包含在仓库中**，因此仅克隆仓库不能直接从原始资料重新运行 `clean.py`：应先依 manifest 和各来源许可取得**与哈希一致**的原始快照，再运行 `python data/ai-investment/clean.py`。`download.py` 再次联网取得的可能是更新版本，不能保证重现 2026-12-03 快照，也不应绕过来源许可。这里的处理后 CSV 只用于已实现视图，不是全行业互斥产品投资总表。

代码许可**未在此授予**；作者若希望别人再使用源码，需另行选择适当开源许可证。数据文件的来源许可不随代码许可证改变。
