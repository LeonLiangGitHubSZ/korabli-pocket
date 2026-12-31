# Korabli Pocket

战舰世界俄服（«Мир кораблей»，Lesta Games）手机助手，做成网页应用（PWA），添加到主屏幕后像 App 一样使用。

- **舰船对比**：收录正式船和正在测试的船（标“测试”，搜“测试”可列出全部）；选船时可以按等级、类型、国家筛选后全选批量添加（一次最多 100 艘），并排比较船体、主炮、副炮、鱼雷、防空、消耗品、作战指令（F 键技能）；点左边的属性名按这一项排序（数值第一次从高到低，再点从低到高；类型、国家、类别、鱼雷型号、消耗品等文字按固定规律排，排好后写明规律），船名表头滑动时固定在顶部，表格最下面一栏固定在底部、点 × 移除这艘船；装甲按部位给出毫米数（艏艉 / 中段甲板、侧板、主装甲带、装甲甲板、炮塔、炮座等）、“艏艉被碾压口径”和核心区位置；船体有各部位血量上限和弹射起步；主炮有数量（门数）；主炮每个弹种都有单发、单轮（齐射一轮）和每分钟伤害，副炮有每分钟伤害（所有副炮合计）；主炮、副炮有前后齐射角（取自浩舰）；鱼雷有反应时间、上浮距离、散布角度（按游戏参数算，和浩舰核对过）和发射管前后最小射界（取自浩舰）；主炮、副炮有水平 / 垂直散布公式（写法同浩舰：6.9×R+78、0.2~0.6(R=50%)~0.8）。数值按游戏代码里的公式换算成港口显示值（满级配件，不含舰长技能和升级品）。
- **单船详情**：逐块装甲厚度、几个距离的散布表（主炮同时列出各弹种的落弹时间和穿甲弹穿深）、主炮各弹种的落角（10 / 14 / 18 / 22 km，取自浩舰）、各弹种的单发 / 单轮 / 每分钟伤害表、副炮参数（伤害、每分钟伤害、穿深、点火、初速）、作战指令的效果和准备进度。
- **战绩**：只用俄服官网接口（vortex.korabli.su）：各模式总览、PR、最高纪录、每艘船的战绩和排序（可按等级、类型、国家筛选，和添加船只时一样）；单船详情里可以看 yuyuko 单船榜前 50 名。
- **自动更新**：GitHub Actions 每天检查一次游戏数据，游戏更新后自动重新生成舰船数据并发布。
- **离线可用**：舰船数据随网页缓存，没网也能对比。

## 开发

接手开发的 AI 请先读 `AGENTS.md`（主人的决定、已有的结论、约定和踩过的坑）。

```bash
npm install
npm run dev          # 本地预览
npm test             # 前端测试（含真实数据检查）
npm run test:data    # 数据管线测试（Python 标准库，无第三方依赖）
npm run data         # 下载最新游戏数据并重新生成 public/data
npm run build
```

数据管线在 `pipeline/`：下载游戏参数文件后用受限的反序列化器读取（只允许内置容器类型，游戏类一律换成空壳），生成 `public/data/ships.json`、`plates.json`（逐块装甲，详情页才用）、`pr.json`、`meta.json`。核心区位置由社区仓库里的船体伤害判定盒（`.splash`，只读取盒子坐标）估算。游戏参数里算不出来的几样取自浩舰的舰船详情：主炮 / 副炮前后齐射角、鱼雷前后最小射界（炮塔、发射管朝向在游戏模型里），主炮落角（按口径、炮塔布局、航速、弹重、初速对上每艘船）。浩舰换了数据版本时只重填这几样；下载失败、或者主炮齐射角对上的船不到一半（可能是浩舰改了格式）时，沿用上一版的值。

## 部署

1. 仓库 Settings → Pages → Source 选 **GitHub Actions**。
2. 可选：在 Settings → Secrets and variables → Actions → Variables 里添加 `KP_ACCOUNT_ID`（俄服账号的数字 ID），战绩页就固定显示这个账号；不设置时第一次打开会让你搜索昵称，保存在本机。注意这个 ID 会出现在公开的网页代码里。
3. 推送到 `main` 自动发布；`Update game data` 工作流每天运行，也可以手动运行（勾选 force 强制重建）。

## 数据来源与许可

| 内容 | 来源 |
| --- | --- |
| 舰船参数（GameParams）、船体伤害判定盒 | [DDFantasyV/MK_RU_Data](https://github.com/DDFantasyV/MK_RU_Data)：俄服客户端每个版本的拆包 |
| 中文船名、消耗品名 | [DDFantasyV/Korabli_localization_chs](https://github.com/DDFantasyV/Korabli_localization_chs)（Apache-2.0） |
| 装甲材质名表、港口数值换算公式、散布算法、模型尺寸换算 | [landaire/wows-toolkit](https://github.com/landaire/wows-toolkit)（MIT） |
| 弹道模型（落弹时间、穿甲弹穿深） | [jcw780/wows_shell](https://github.com/jcw780/wows_shell)（MIT） |
| 主炮 / 副炮前后齐射角、鱼雷前后最小射界、主炮落角 | [浩舰](https://iwarship.net/wowsdb/)（游戏参数里没有炮塔、发射管朝向，算不出来，直接用浩舰的值） |
| 俄文船名、战绩 | 俄服官网接口 vortex.korabli.su |
| 详情页船图 | 官网舰船列表的 `icons.large`，网页直接从 glossary.korabli.su 加载，不进仓库 |
| 详情页插画 | 官方商店 armory.korabli.su 商品的宣传图（金币船 / 特殊船），每天收集一次、累积保留，每 30 天从网页存档补已下架的；官网新闻头图里人工核对过的（`pipeline/news_art.json`）。网页直接从官方图片服务器加载 |
| PR 期望值 | [wows-numbers](https://wows-numbers.com)（国际服数据，俄服独有的船没有） |
| 单船榜 | yuyuko（只含它收录的账号，不是全服） |

`pipeline/armor_materials.json` 的材质名表取自 landaire/wows-toolkit，原 MIT 许可全文见 `pipeline/armor_materials.LICENSE`。

本项目与 Lesta Games 无关，游戏数据版权归其所有，数值以游戏内为准。
