# 次元雷达 · ACG News Radar

纯聚合的二次元游戏资讯站：只收集、归类、去重，并把每一条资讯链接回官方或媒体原文。不调用生成式 AI，不改写原文，不代表任何厂商立场。

- 线上地址：https://yizihang.github.io/
- 更新频率：GitHub Actions 每 5 分钟巡检一次；页面每 60 秒检查一次新数据（超过 20 分钟未更新会标注「可能延迟」）
- 当前来源（21 个）：
  - 米哈游官方：原神、崩坏：星穹铁道、绝区零、崩坏3、崩坏学园2、未定事件簿、星布谷地
  - 其他厂商官方：鸣潮、战双帕弥什（库洛游戏）；明日方舟、明日方舟：终末地（鹰角网络）；重返未来：1999（深蓝互动）；阴阳师（网易）；异环（完美世界）
  - 行业媒体 RSS：游研社、游戏茶馆、机核、GameLook、Gematsu、AUTOMATON WEST、4Gamer

## 目录结构

```
index.html                          页面入口
assets/styles.css                   响应式样式（明/暗双主题）
assets/app.js                       原生 JS：搜索、筛选、收藏、弹窗、自动检查更新
assets/favicon.svg                  站点图标
scripts/aggregate.py                纯标准库 Python 聚合脚本（不依赖第三方包）
data/news.json                      聚合结果（由工作流自动提交）
.github/workflows/update-news.yml   每 5 分钟定时抓取
```

## 本地运行

```bash
# 1. 抓取一次最新数据
python3 scripts/aggregate.py

# 2. 启动静态服务
python3 -m http.server 8765 --bind 127.0.0.1
# 打开 http://127.0.0.1:8765/
```

调试单个来源：`python3 scripts/aggregate.py --debug genshin,wuwa,endfield`

## 更新机制说明

- 工作流使用 `cron: "*/5 * * * *"`，同时支持手动触发（Actions → 巡检并更新资讯数据 → Run workflow）和脚本/工作流变更时触发。
- GitHub Actions 的定时任务属于尽力调度，高峰期可能排队；页面超过 20 分钟没拿到新数据会明确提示「可能延迟」。
- GitHub Pages 对静态文件有约 10 分钟的 CDN 缓存；前端首次加载失败时会回退到 jsDelivr 镜像读取数据，保证页面可用。
- 单次抓取失败时会保留 `data/news.json` 中该来源的上一次内容并标记为缓存，不会把已有资讯清空。

## 新增来源

在 `scripts/aggregate.py` 顶部的 `SOURCES` 注册表登记来源，并实现对应的 `fetch_xxx` 函数，在 `FETCHERS` 中挂接，运行 `--debug` 验证后提交即可，工作流会自动带上新来源。