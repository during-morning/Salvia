# Salvia 的 AI Agent 调用方式

推荐传入参数数组，避免 shell 把链接里的 `&` 或关键词中的特殊字符解释成命令。使用 `--json` 获取结果，不需要打开终端界面或网页，也不需要模拟按键。

## 先检查安装

```powershell
salvia --version
salvia --help --json
salvia -platforms --json
salvia -search youtube "测试" --limit 2 --demo --json
salvia -download youtube x0123456789 --format m4a --demo --json
```

`--demo` 用于检查调用流程，不会产生实际下载文件。正式搜索后使用结果的 `url` 查询格式或下载。需要登录的项目可用 `--all` 查看，不能直接选择。

## 用 Python 搜索并列出首个结果的可用格式

```python
import json
import subprocess

def salvia(*args):
    result = subprocess.run(
        ["salvia", *args, "--json"], capture_output=True, encoding="utf-8"
    )
    if not result.stdout.strip():
        raise RuntimeError(result.stderr)
    data = json.loads(result.stdout)
    if result.returncode or not data["ok"]:
        raise RuntimeError(data["message"])
    return data

hits = salvia("-search", "youtube", "Blender 入门", "--limit", "5")
if hits["items"]:
    url = hits["items"][0]["url"]
    options = salvia("-formats", "youtube", url)
    for item in options["items"]:
        print(item["id"], item["title"], item.get("format"))
```

用户选定要下载的内容和格式后，可以调用 `salvia("-download", "youtube", url, "--format", item_id, "--output", directory)`。格式 ID 直接使用 `-formats` 返回的 `id`，保留 `f:` 前缀。播放列表会先返回条目列表，用 `--index N` 指定其中一个，再查询格式和下载。不会自动下载整个合集。

## 结果约定

`-search`、`-formats`、`-download`、`-platforms` 都可以省略命令开头的横线，也可以使用两条横线。每次调用只输出一个 JSON 对象。退出码与 `code` 相同。

| 字段 | 含义 |
| --- | --- |
| `ok`、`code` | 成功为 true 和 0。执行失败为 1，参数或选择错误为 2 |
| `command`、`message` | 命令名和人类可读的说明。程序逻辑使用结构化字段 |
| `items` | 结果列表。平台有 `actions`，视频搜索结果有 `url`，视频格式有 `format.ext`、`format.audioOnly` 以及可选的 `height` 和 `estimatedBytes` |
| `tasks` | 本次队列任务的终态，失败时查看 `error` |
| `files` | 实际输出文件路径。查询、模拟运行或没有产出时为空数组 |
| `demo` | 是否使用模拟数据 |
| `action` | 需要用户处理时出现，包含 `type`、`site` 及可能的 `url` |

指定的格式不可用时，返回码为 2，`items` 列出已解析的可选项。不要在未确认时改用其他画质。需要用户处理时，返回码为 1。若 `action.type` 是 `login`，让用户在自己的浏览器中登录。用户选择登录后用相同参数加 `--login`，登录成功会重试一次。若为 `verification`，请让用户处理站点验证。若为 `official_app`，请把官方链接展示给用户，由用户在官方应用中离线保存。不要向用户索取密码或 Cookie。

## 平台差异

- `salvia -search animeko "关键词" --json` 搜索内置聚合源。用 `salvia '@animeko' --json` 查看源 ID，单站搜索写成 `salvia -search animeko:2k-dongman "关键词" --json`。结果的 `url` 是来源页面。
- `salvia '@source verify' --json` 检查四个预设订阅的结构。原有 `@` 命令输出的是视图对象，状态在 `status` 中。小说下载加 `--clean` 可应用内置净化规则。

- `youtube`、`bilibili` 可凭链接或编号下载有权保存的视频。抖音使用 `douyin` 加作品链接。默认选择最佳视频。可用 `--quality 720p --format mp4` 严格指定条件。
- `novel` 按书名重新搜索，用 `--index N` 指定一本书，使用 `--format epub` 或 `--format txt`。不同时间返回的排序可能变化。
- `apple` 查询 Apple Music 曲目和官方链接。使用 `--country us` 切换目录地区。用 `-download apple <链接> --format json` 导出最多 200 条曲目信息，`--json` 控制命令输出，两者可以同时使用。仅对用户提供的无 DRM 本地文件使用 `--local` 复制或转码。其他音乐平台在新命令中提供搜索。
- `--connections` 适用于分片下载，取值 1–32。音视频分离时每个流分别使用该上限。`--output` 用于指定本次的目录。建议每个独立任务使用独立目录，以避免同名文件冲突。
