# AI 投资可视化 · GitHub Pages 版本

这是**无需本地安装或编译即可浏览的静态网站**。图表、筛选、年度对照、PCA 与来源链接在浏览器中工作。`static-data.json` 是 2026-12-03 核查的数据快照；处理后的金额、领域标签、国家排序与不同指标**不可跨来源相加**，请参考 [代码与数据说明](CODE-AND-DATA.md)。

## 发布成 `github.io` 网站

1. 在 GitHub 建一个公开仓库，仅将**本目录里的内容**放在仓库根目录。不要上传课程工作区、`deepseek_api.txt`、`.env` 或个人资料。可命名为 `ai-investment-dashboard`。
2. 打开仓库 **Settings → Pages → Build and deployment**，选择 **Deploy from a branch**，分支选 `main`、目录选 `/ (root)`，保存。
3. 等待 GitHub 部署完成，访问 `https://你的用户名.github.io/ai-investment-dashboard/`。若仓库名恰为 `你的用户名.github.io`，则地址是 `https://你的用户名.github.io/`。
4. 不需要购买 Vercel、安装 Python、设置 DeepSeek 密钥或设置 Build Command。修改文件并推送到 GitHub 后，Pages 自动更新。

**本站不支持在线 DeepSeek 问答。** GitHub Pages 只提供静态文件，无法运行 Python 后端，也无法隐藏 API 密钥。不要把密钥写入 JavaScript、公开仓库或 Issues。原始本地版的受约束问答代码、处理后数据与运行方法见 [代码与数据说明](CODE-AND-DATA.md)；页面上的“问答说明”只解释这一边界，不承诺可在线提问。

课程展示地址：https://kiwi499.github.io/ai-investment-dashboard/ ，仓库：https://github.com/kiwi499/ai-investment-dashboard 。请核查 `DATA-SOURCES.md` 所述来源许可；CSET 数据标注为 **CC BY-NC 4.0**。公开仓库不等于代码已经选择开放源码许可，作者可自行决定并添加 LICENSE。

重新生成站点：在课程工作区根目录运行 `python build_github_pages.py`；确认选定页面/处理表改动后，运行 `python build_github_pages.py --refresh` 显式刷新生成文件。这个命令只处理白名单文件，不修改论文正文或附录。
