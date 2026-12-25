# ❀ Salvia

一个输入框搞定**视频、音乐、番剧、小说**的搜索与下载。终端界面（TUI）和网页界面共用同一套内核，单个可执行文件，自带 ffmpeg，不需要 Python / yt-dlp。

```
@music 晴天          聚合搜索各音乐平台
@video:bilibili 原神   只搜 B站
@anime 葬送的芙莉莲    番剧：Bangumi 资料 + B站正版 + BT 资源
@novel 三体          按 Legado（阅读）书源搜小说，导出 TXT / EPUB
https://b23.tv/xxxx   直接粘贴链接（或 BV 号、YouTube id、歌曲 id …）
```

## 安装

### 安装包

到 [Releases](https://github.com/during-morning/Salvia/releases/latest) 下载对应系统的文件：

| 系统 | 安装包 | 免安装 |
| --- | --- | --- |
| Windows x64 | `salvia-<版本>-windows-x64-setup.exe`（装到用户目录并加入 PATH，无需管理员） | `salvia-<版本>-windows-x64.zip` |
| macOS Apple 芯片 | `salvia-<版本>-macos-arm64.pkg`（装到 `/usr/local/bin`） | `salvia-<版本>-macos-arm64.tar.gz` |
| macOS Intel | `salvia-<版本>-macos-x64.pkg` | `salvia-<版本>-macos-x64.tar.gz` |
| Linux x64 | `salvia_<版本>_amd64.deb`（`sudo apt install ./salvia_*.deb`） | `salvia-<版本>-linux-x64.tar.gz` |
| Linux arm64 | `salvia_<版本>_arm64.deb` | `salvia-<版本>-linux-arm64.tar.gz` |

安装包没有付费签名：Windows 若出现 SmartScreen 提示，点「更多信息 → 仍要运行」；macOS 若提示无法验证开发者，在 Finder 里右键 `.pkg` →「打开」，或到「系统设置 → 隐私与安全性」点「仍要打开」。

### 一行命令

macOS / Linux（装到 `~/.local/bin`）：

```sh
curl -fsSL https://raw.githubusercontent.com/during-morning/Salvia/main/install.sh | sh
```

Windows PowerShell（装到 `%LOCALAPPDATA%\Programs\Salvia` 并加入 PATH）：

```powershell
irm https://raw.githubusercontent.com/during-morning/Salvia/main/install.ps1 | iex
```

如果已在项目目录生成当前版本的 Windows 包，执行 `.\install.ps1 -Local` 即可离线安装或升级。它会在 `dist-local\release` 和 `dist\release` 中查找与 package.json 版本一致的 ZIP，校验 SHA-256 并测试启动后再替换程序。加 `-InstallDir 'D:\Apps\Salvia' -NoPath` 可指定目录并保留原 PATH。在线命令安装 GitHub 上最新的正式版本，未发布的本地改动请用 `-Local`。

### npm / bun

需要 Node.js 22.13 或更新版本（推荐 24）。

```sh
npm install -g salvia
# 或
bun add -g salvia
```

不安装直接运行：`npx salvia` / `bunx salvia`。npm 版本的 ffmpeg 由 [ffmpeg-static](https://github.com/eugeneware/ffmpeg-static) 在安装时下载。

## 使用

运行 `salvia` 进入全屏终端界面：顶部一个输入框，下面是结果区和任务区，支持鼠标点击、滚轮、拖选复制。

| 输入 | 作用 |
| --- | --- |
| `@music <歌名>` / `@video <关键词>` / `@anime <番剧名>` / `@novel <书名>` | 聚合搜索 |
| `@music:netease 晴天`、`@video:youtube …`、`@anime:bt …`、`@novel:<书源名> …` | 只搜一个平台（`@help` 看全部） |
| `@parse <链接或编号>` 或直接粘贴链接 | 解析单个视频 / 歌曲 / 歌单 / 合集 / UP 主 / 磁力链接 |
| `@login bilibili｜netease｜qqmusic｜spotify｜douyin` | 用浏览器登录自己的账号（解锁自己账号能看的清晰度 / 音质） |
| `@dir <目录>` | 下载目录 |
| `@source add <链接或文件>` | 导入 Legado 书源 |
| `@setting` | 主题、列表样式、下载线程数等 |
| `@proxy <网站｜*> <http://代理>` | 按网站设置代理 |
| `@web [端口]` | 在浏览器里打开网页版（默认 8080） |
| `@web:server [端口]` | 局域网多人共享的服务器模式 |
| `@help` | 全部命令 |

普通文字不会被猜测，会让你选择要搜的类型。

### 书源

小说搜索使用 [Legado（阅读）](https://github.com/gedoor/legado) 格式。内置中文维基文库和 10 个通过抽测的书源。[来源清单和检查方法](docs/SOURCES.md)列出了订阅地址、抽测范围和净化规则。

```
@source presets                            查看 good、xiu2、yiove、yck 四个订阅
@source verify                             读取四份列表并检查格式，不导入
@source add xiu2                           导入该完整列表并订阅，可能含第三方脚本
@setting purification on                   TXT 和 EPUB 导出时启用净化，off 关闭
@source add https://example.com/书源.json   导入并订阅这个链接
@source add D:\书源.json                    从本地文件导入（不订阅）
@source update                              重新读取所有订阅：新增的导入，下架的删除
@source                                     查看书源和订阅（点订阅可单独更新）
@source rm <书源名、网址或订阅链接>          删除书源，或取消订阅并删除它的书源
@check [关键词]                             检查哪些书源能用
```

想在几台电脑上用同一套书源：把书源 JSON 放进一个 GitHub 仓库或 Gist，每台电脑 `@source add <链接>` 一次，以后改了书源推送上去，再 `@source update` 就同步了。`github.com/…/blob/…` 文件页面链接会自动换成 Raw 链接。

私有仓库 / 私密 Gist 也可以：Salvia 读取 GitHub 链接时会带上你的 GitHub 登录——来自已登录的 GitHub CLI（`gh auth login`），或环境变量 `GH_TOKEN` / `GITHUB_TOKEN`。登录只发给 GitHub 本身，不会写进订阅链接。

书源里可以有可执行脚本，只导入你信任的来源。

### 命令行脚本模式

从 0.1.2 起，脚本和 AI Agent 可以直接使用以下命令。命令名支持 `-search`、`search` 和 `--search` 三种写法。PowerShell 里请给含有 `&` 的链接加引号。

```powershell
salvia -platforms --json
salvia -search youtube "Blender 入门" --limit 5 --json
salvia -search animeko "葬送的芙莉莲" --limit 5 --json
salvia -formats youtube "<视频链接或编号>" --json
salvia -download youtube "<视频链接或编号>" --quality 1080p --format mp4 --output "D:\Videos" --connections 16 --json
salvia -download bilibili "<BV 号>" --format best
salvia -search novel "西游记" --json
salvia -download novel "西游记" --index 1 --format epub --clean
salvia -search apple "Bach" --country us --json
salvia -download apple "<歌曲或专辑链接>" --format json --output ".\Catalog" --json
salvia -download apple --local "D:\Music\recording.m4a" --format mp3 --output ".\Exports"
```

- 用 `-formats` 查看当前链接允许的格式。视频按实际可用的 MP4、WebM 和音频格式列出，也可把返回的完整格式 ID 传给 `--format`。指定画质时严格匹配，不自动降级。未指定则选最佳视频。合集先列出条目，再用 `--index N` 选一项，序号从 1 开始。
- `--connections` 指定每个视频流的分片并发数（1–32）。`--output` 指定本次保存目录。这两个参数都不修改全局设置。
- 可直接获取的视频会立即下载。需要登录时，B站、抖音等支持浏览器登录的平台会提示用户操作。添加 `--login` 后，遇到登录要求时打开登录页，完成后重试一次。人机验证、付费和会员权限仍需在平台处理。
- `@animeko` 列出内置的 Animeko 数据源。`@anime:animeko 关键词` 聚合搜索，`@anime:animeko:2k-dongman 关键词` 指定单站。网页中点击结果打开来源页面，CLI 的 `url` 返回页面地址。
- Apple Music 使用[公开目录接口](https://performance-partners.apple.com/search-api)查询曲目和官方链接。导出的 JSON 仅包含曲目信息。可将已有的无 DRM 本地音频复制或转为 MP3、M4A、FLAC、Opus、Ogg，不会覆盖同名文件。不提供受保护订阅音频的提取。
- 新命令使用 `--json` 时，标准输出为单个 JSON 对象，包含 `ok`、`command`、`code`、`message`、`items`、`tasks`、`files`、`demo`。退出码 0 表示成功，1 表示执行失败，2 表示参数或选项错误。请以 `files` 为实际产出，模拟下载时它为空。详见 [Agent 调用示例](docs/AGENT-CLI.md)。

原有的交互命令和 `--pick` 脚本仍可使用：

```sh
salvia @music 晴天 --pick 1               # 搜索并下载第一个结果
salvia https://www.bilibili.com/video/BV… --pick best
salvia @video 关键词 --json               # 输出 JSON
salvia web                                # 只开网页版
```

PowerShell 会把 `@xxx` 当成自己的语法，要加引号：`salvia '@music 晴天' --pick 1`。

### 数据位置

设置、登录 Cookie、下载记录（SQLite）、导入的书源都在 `~/.salvia`（Windows：`%USERPROFILE%\.salvia`），可用环境变量 `SALVIA_HOME` 改到别处。卸载程序不会删除这个目录。

## 支持的网站

- **视频**：B站（含番剧、合集、收藏夹、UP 主空间、音频）、YouTube（含频道、播放列表）、抖音（需登录）
- **音乐**：网易云、QQ音乐、酷狗、酷我、咪咕、千千、5sing、Jamendo、JOOX、汽水音乐、Apple Music、Spotify（仅元数据，音频从其他平台匹配）
- **番剧**：Bangumi、B站、Animeko 来源搜索、动漫花园 / Mikan / ACG.RIP（BT）
- **小说**：Legado 书源、订阅检查、可选的正文净化和 TXT / EPUB 导出

部分平台在中国大陆以外访问受限，可以用 `@proxy` 为该网站指定代理。

## 从源码构建

```sh
git clone https://github.com/during-morning/Salvia.git
cd Salvia
npm install
npm run cli             # 直接运行终端界面（tsx）
npm run dev             # 网页版开发模式（Vite + 后端）
npm test                # 测试
npm run bench:download  # 本地测试下载，校验每次写入结果
npm run build           # 单文件可执行程序 → dist/salvia(.exe)
node scripts/package.mjs           # 当前系统的安装包 → dist/release
node scripts/build.mjs --npm       # npm 包 → dist/npm
```

推送 `v*` 标签后，GitHub Actions 会在 Windows / Linux / macOS 上分别构建安装包并发布 Release（见 `.github/workflows/release.yml`）。代码结构见 [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)。

## 说明

- Salvia 不破解 DRM、不绕过会员限制：会员内容只能用你自己账号的权限下载（`@login`）。
- BT 资源来自公开索引，下载时会向其他人分享片段，完成后立即停止；是否下载、下载什么由使用者自行负责。
- 请遵守所在地法律和各网站的服务条款，下载内容仅供个人学习使用。
