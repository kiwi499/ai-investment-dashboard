# 可追溯 AI 投资与数据中心可视化

本项目是《面向 AI 投资方向与数据中心建设的可追溯交互可视化设计与实现》课程论文的配套实现。它将地区 AI 私人融资、企业应用领域融资，以及数据中心施工和用电背景放在**分开标注口径**的交互视图中，支持筛选、同源对照、选点查看数值与回查来源。

**[打开在线演示（GitHub Pages）](https://kiwi499.github.io/ai-investment-dashboard/)** · [数据来源与许可](DATA-SOURCES.md) · [代码与数据边界](CODE-AND-DATA.md)

> **先说明范围：** 在线演示是静态网站，图表可用，但**不运行 DeepSeek 问答**。论文中的 AI 问答案例来自本地 Python 版本；请勿将 GitHub Pages 上的“问答说明”理解成可在线调用模型。展示使用核查于 2026-12-03 的历史数据快照，不是实时行情，也不是投资建议。

## 能查看什么

- 地区年度融资趋势及所选数据点的单位、时间和公开来源。
- 固定国家、年份、已披露／含估计口径后，比较候选应用领域排行、十年折线与逐年金额表；PCA 散点仅用于探索走势形状。
- 国家—领域原值矩阵及基准年差额／相对变化；缺失值不按零处理。
- 美国月度数据中心施工与地区年度用电占比的**独立视图**，不跨单位求和或推断因果。
- 本地版提供选点后受约束的问答：数值由本地记录计算，模型只负责识别问题或从已计算证据中选编号。

**解释限制：** CSET 企业领域标签可能重叠，不能把排行金额当作互斥产品份额；“全球”序列包含部分地区，不能和所含地区相加；私人融资、建筑施工支出与用电比例统计对象不同。数据定义和许可请先看 [`DATA-SOURCES.md`](DATA-SOURCES.md)。

## 本地启动：静态展示（不调用 API）

需要 Python 3.9 或更新版本；在本仓库根目录执行：

```powershell
python -m http.server 8000
```

打开 <http://127.0.0.1:8000/>；`Ctrl+C` 停止。也可以直接用上方在线演示，不必安装 Python、Node.js 或任何前端依赖。静态版使用仓库中的 `static-data.json`，不请求 `/api/ask`。

## 本地启动：问答与只读 API（可无密钥）

在本仓库根目录的另一个终端执行：

```powershell
python code-and-data/server.py
```

打开 <http://127.0.0.1:8766/>，先点击图表中有原值的数据点，再提问。服务只监听 `127.0.0.1`，读取仓库附带的 `data/ai-investment/processed/` 数据；不必先重新下载或清洗。若端口被占用，请停止占用该端口的旧服务，避免误认旧版页面。按 `Ctrl+C` 结束。

### DeepSeek API 是否需要密钥？

**默认不需要，也不建议仅为浏览而配置。** 无密钥时本地服务用规则判断问题并选取本地证据，响应标记 `offline_no_key`；这可以检验交互与计算，**不能复现在线模型调用**。仅当本地服务检测到有效密钥、用户选点并提出符合范围的问题时，才可能调用 `https://api.deepseek.com/chat/completions`（默认模型 `deepseek-chat`）。GitHub Pages 绝不会调用它。

如需**自行承担费用并自愿核验在线调用**，请在启动本地服务的同一个 PowerShell 窗口输入自己的密钥，勿把密钥发给作者或加入仓库：

```powershell
$secret = Read-Host '输入自己的 DeepSeek API 密钥' -AsSecureString
$env:DEEPSEEK_API_KEY = [System.Net.NetworkCredential]::new('', $secret).Password
python code-and-data/server.py
```

停止服务后，运行 `Remove-Item Env:DEEPSEEK_API_KEY` 清理当前终端的环境变量。代码也支持 `AI_INVESTMENT_KEY_FILE` 指定**仓库外部**的私有密钥文件；切勿上传 `.env`、`deepseek_api.txt` 或其他凭据。

本地服务会先检查选点及问题。若进入在线流程，首次请求把**问题及选点类别**发给模型以分类意图；分析问题可能发出第二次请求，将**问题及少量同源、同口径的本地计算证据句**发给模型，让它只选 1—3 个证据编号。**金额和最终显示的证据句由本地数据计算**，不是模型生成；原始数据整表和密钥不会发给浏览器或作为整表送往模型，但问题与有限证据会发送到第三方，且 API 请求可能收费。网络故障或响应无效时回退本地规则，标记 `offline_fallback`；在线路径分别标记 `ai_intent`（意图识别）和 `ai_analysis`（分析证据选择）。因范围不符直接拒答时可能显示 `local`。这些标记不是模型准确率证明，在线重试也不保证复现论文中的个别回答。实现见 [`code-and-data/ai_assistant.py`](code-and-data/ai_assistant.py)。

## 目录和审查顺序

| 路径 | 审查用途 |
| --- | --- |
| `index.html`、`app.js`、`static-data.js`、`static-data.json`、CSS | GitHub Pages 的静态图表、固定快照及浏览器端同口径计算。 |
| `code-and-data/server.py`、`ai_assistant.py` 及同目录页面 | 本地只读服务、选点校验、受约束问答与故障回退；**不在 Pages 上运行**。 |
| `data/ai-investment/processed/*.csv`、`quality_report.json` | 页面使用的处理后数据及清洗的输入、排除、输出计数。 |
| `data/ai-investment/manifest.json` | 原始资料 URL、核查时间和原始文件 SHA-256。 |
| `data/ai-investment/download.py`、`clean.py` | 下载及清洗步骤的源码。 |
| `tests/test_static_site.py` | 静态版资源边界与 JS/Python 计算对照测试。 |

建议先看在线图表并点击数值核查来源，再阅读 [`CODE-AND-DATA.md`](CODE-AND-DATA.md) 和质量报告核对口径；如需检查本地问答，最后启动 `code-and-data/server.py`。

已安装 **Node.js** 时，可在仓库根目录运行回归测试：

```powershell
python -B -m unittest discover -s tests -v
```

其中一项测试用 Node.js 执行 `static-data.js` 并与 Python 的矩阵、趋势结果对照；**Node.js 仅为测试所需，浏览及运行本地服务都不依赖它**。这些测试不是用户任务实验，也不是 DeepSeek 回答准确率测评。

## 复现和许可边界

- 仓库包含展示快照、处理后 CSV 和质量报告，足以检查当前页面与确定性计算；**不包含全部原始 ZIP、原始元数据和私有密钥**。直接运行 `clean.py` 会因为缺少与 `manifest.json` 中 SHA-256 一致的原始快照而停止。从原始文件完整重做清洗前，须自行按来源许可取得匹配版本；重新下载可能得到不同版本。
- CSET 数据标注 **CC BY-NC 4.0**；OWID 所转引的第三方底层资料可能有独立使用条款。详见 [`DATA-SOURCES.md`](DATA-SOURCES.md)。公开可阅读不等于代码已授予开放源码许可证；本仓库当前未另行添加代码许可证。
- PDF 截图、少量实际在线请求及自动化测试仅说明具体展示或路径，不构成系统性模型测评、用户实验或跨来源因果证据。
