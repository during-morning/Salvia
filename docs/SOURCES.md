# 书源、净化规则和 Animeko

## 书源检查

0.1.2 构建时读取了以下四份 Legado 列表。四个地址都返回 HTTP 200 且 JSON 可解析。下表记录了本次快照，远端文件以后可能变化。

| 订阅代号 | 包含名称和网址的书源 | 已启用且核心字段齐全的文本书源 |
| --- | ---: | ---: |
| [good](https://raw.githubusercontent.com/shidahuilang/shuyuan-bak/main/good.json) | 2,973 | 1,952 |
| [xiu2](https://bitbucket.org/xiu2/yuedu/raw/master/shuyuan) | 22 | 12 |
| [yiove](https://raw.githubusercontent.com/liufuyou/read/main/sources/yiove-novel.json) | 714 | 704 |
| [yck](https://raw.githubusercontent.com/liufuyou/read/main/sources/yck-novel.json) | 267 | 252 |

按 `bookSourceUrl` 去重后共 3,196 项。核心字段检查包括搜索地址、书名、书籍链接、章节列表、章节地址和正文规则。通过这一检查的站点仍可能需要登录、限制地区或已更换页面结构。

从不需要嵌入脚本的 HTTPS 候选里抽测了 32 个站点。以“西游记”搜索，12 个返回了相关书名，10 个在后续验证中也解析出了有标题和链接的章节目录。内置这 10 个站点和原有的中文维基文库。抽测没有逐章验证正文。可用 `@check 西游记` 检查当前网络环境下各站点的搜索响应。

- `@source presets` 查看完整列表地址。`@source verify` 重新检查四份订阅的结构，不导入、不执行其中的脚本。
- `@source add xiu2` 等命令订阅整份列表。整份列表可能包含可执行脚本，且大规模并发搜索会增加网络流量，只添加你信任和需要的来源。
- `@source update` 更新主动订阅的列表。`@source rm xiu2` 等命令取消对应订阅并删除它独有的书源。

## 净化规则

内置来自 [jinghua.json](https://raw.githubusercontent.com/shidahuilang/shuyuan-bak/main/jinghua.json) 的 26 条规则。按上游顺序和开关应用 24 条，保留两条停用的分段规则。支持常用 Java 正则内联标记、水平空白字符和中文单词字符，复杂表达式与 Android 阅读的处理可能有所差异。

默认保留原文。用 `@setting purification on` 开启 TXT 和 EPUB 导出净化，或仅对本次命令使用 `--clean`。净化可能改变标点或删掉疑似广告的段落。缓存保留未应用该规则集的正文，关闭净化后可重新导出。

## Animeko 搜索

[Animeko 项目说明](https://github.com/open-ani/animeko)列出了内置 BT 来源和所用的第三方在线订阅。Salvia 已有动漫花园和 Mikan，另从 [creamycake-anime 的订阅仓库](https://github.com/creamycake-anime/animeko-subs)读取 [css1.json](https://sub.creamycake.org/v1/css1.json) 和 [bt1.json](https://sub.creamycake.org/v1/bt1.json)，打包了 26 个可搜索的来源配置。未打包需要自定义授权请求的 `xifan-dongman-next`。打包内容限于名称、地址、优先级和搜索结果解析规则。

| 用法 | 作用 |
| --- | --- |
| `@animeko` | 列出内置来源和单站搜索写法 |
| `@anime:animeko 番剧名` | 并发搜索优先级 0–2 的来源，单站超时 5 秒 |
| `@anime:animeko:2k-dongman 番剧名` | 指定来源，包括优先级 3–4 的站点 |
| `salvia -search animeko "番剧名" --json` | 供脚本获取结果、来源名和页面链接 |

网页中点击搜索结果会打开对应站点，终端中选择结果显示网址。不同站点可能临时不可用。该集成提供来源搜索，不含 Animeko 客户端或视频文件。维护者可运行 `node scripts/update-animeko.mjs` 刷新搜索配置，检查变化后再构建。
