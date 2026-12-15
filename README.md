<p align="center"><img src="public/kuaibo.png" width="84" alt="果播"></p>
<h1 align="center">果播 · Guobo</h1>
<p align="center"><strong>粘贴链接直接播放，接入剧库连续看剧。</strong></p>
<p align="center">简体中文 · <a href="README.en.md">English</a></p>
<p align="center">
  <a href="https://github.com/guobo-player">组织主页</a> ·
  <a href="#快速开始">快速开始</a> ·
  <a href="#构建-mac-版">Mac 版</a> ·
  <a href="#接入自己的剧库">剧库接口</a> ·
  <a href="https://github.com/guobo-player/guobo/releases">版本下载</a> ·
  <a href="LICENSE">MIT</a>
</p>

果播是一款支持 **MP4 和 HLS（M3U8）** 的开源视频播放器。你可以在浏览器和 Mac 上打开视频链接，也可以用同一套剧库接口提供搜索、分类、选集和自动连播。仓库还包含 Telegram 小程序播放页。

**[去黄果看短剧](https://aitap.vip/huangguo/mini/?hg_src=G02)** · 在浏览器里按题材选剧，免安装、免注册，免费观看。仅限年满 18 周岁的观众。

<table>
  <tr><th width="44%">网页版 · 题材筛选</th><th width="56%">macOS · 原生播放器</th></tr>
  <tr>
    <td><a href="docs/web.png"><img src="docs/web.png" alt="网页版示例剧库和分类标签"></a></td>
    <td><a href="docs/mac.png"><img src="docs/mac.png" alt="Mac 客户端的剧库侧栏和原生播放区"></a></td>
  </tr>
</table>

## 可以做什么

| 使用场景 | 操作 |
| --- | --- |
| 手上有视频链接 | 在搜索框粘贴 MP4 或 M3U8 地址。网页版还可复制单集地址或下载 M3U 播放列表。 |
| 想按题材找剧 | 切换「大众剧场」和「18+ 专区」，选择接口返回的题材。切换分区时会清空上次的筛选。 |
| 连续看几集 | 当前集播完后自动进入下一集。末集和单条直链播完即停。网页版还支持续播、倍速和画中画。 |
| 用 Mac 键盘控制 | 在搜索框外按左右方向键，后退或前进 5 秒并继续播放。剧库侧栏支持滚动和翻页。 |
| 从 Telegram 打开 | 用小程序入口直接定位大众剧场的指定剧集，也可以转到本地播放器。 |

## 快速开始

准备 Node.js 24.2 或更高版本及 npm。打开终端，运行以下命令。

```sh
git clone https://github.com/guobo-player/guobo.git
cd guobo
npm ci
npm run dev
```

在浏览器打开 [本机播放器](http://127.0.0.1:5296/)，粘贴自己可访问的 MP4 或 M3U8 地址即可试播。站外链接可能受来源站的跨域或格式限制。

**想体验选集和连播？** 安装带有 `libx264` 的 FFmpeg，在项目目录另开一个终端。

```sh
npm run fixture
```

等终端提示测试视频就绪，打开「港湾灯火」。第 1 集是横屏 MP4，第 2 集切换到 HLS。将第 1 集拖到结尾，即可测试自动连播。「屋顶的小花园」可用于竖屏测试。

示例剧库提供 7 部虚构作品。两个分区均使用本机生成的静音测试图案，片名和简介仅用于演示。测试媒体服务监听本机 8991 端口，按 Ctrl+C 停止并清理临时视频。

## 构建 Mac 版

需要 macOS 14 或更高版本和 Xcode 命令行工具。完成 `npm ci` 后运行以下命令。

```sh
npm run build:mac
open dist-mac/Release/果播.app
```

构建脚本为本机架构生成 App 和 ZIP，仅使用本地签名，未经 Apple 公证。Mac 客户端可独立播放直链。要浏览示例剧库，请同时运行上面的网页服务和测试媒体服务。

## 接入自己的剧库

网页版、Mac 和小程序共用下面的 HTTP 接口。用 [示例实现](server/api.mjs) 和 [接口测试](test/server.test.mjs) 核对请求与返回字段。

| 请求 | 用途 |
| --- | --- |
| `GET /api/catalog` | 按 `scope`、`q`、`genre`、`page`、`sort` 查询，返回 `items`、`genres`、`total`、`pages`。 |
| `GET /api/detail` | 用 `id` 和 `scope` 获取作品、首集编号和各线路的分集。 |
| `POST /api/playback` | 查询参数为 `id`、`scope`、`number`、`line`，JSON 请求体中用 `backup` 选择备用线路，返回 `url` 和 `hasBackup`。 |
| `GET /api/cover/…` | 读取卡片上 `poster` 对应的封面。 |
| `GET / POST / DELETE /api/searches` | 读取、提交或移除最近搜索。示例服务返回空列表。 |

开发时，如果自己的兼容服务运行在本机 9000 端口，停止默认开发服务后运行 `KUAIBO_API_PORT=9000 npm run dev`。Mac 同样通过 5296 端口访问。生产部署时，将同源的上述 API 路径转发给自己的服务。

小程序示例路径为 `/mini?id=harbor-lights&ep=1`。在 Telegram 中使用时，需要自行配置机器人、可访问的 HTTPS 站点和媒体地址。仓库包含播放页面，私有服务、机器人后台、生产片源和用户数据由接入方自行管理。

### 数据与隐私

- 示例服务不写入搜索记录或终端使用记录。网页将播放偏好和最多 200 条观看历史保存在当前浏览器中。直链可能出现在浏览器地址栏和历史中，请勿分享带有临时凭证的链接。
- 剧库请求使用 `X-Kuaibo-Client` 区分网页（`web`）、Mac（`macos`）和小程序（`mini`）。此标记仅用于来源统计。接入方应独立校验身份并说明数据留存方式。
- 视频画面分析和图标叠加在本机完成，原视频文件保持不变。跨域、画中画或外部播放时，部分叠加效果可能不可用。

## 技术栈与目录

| 目录 | 实现 |
| --- | --- |
| [src/](src/) | Vue 3、Vue Router、Vite、hls.js，包含网页和小程序播放页 |
| [macos/](macos/) | SwiftUI、AVKit、AVFoundation、JavaScriptCore |
| [server/](server/) · [server.mjs](server.mjs) | Node.js 示例剧库、封面和静态文件服务 |
| [tools/](tools/) · [test/](test/) | FFmpeg 本地样例生成、Node.js 测试 |

## 构建与验证

```sh
npm test
npm run build
npm start
```

`npm start` 提供构建后的网页和示例接口，默认使用 5296 端口，请先停止同端口的开发服务。网页和测试媒体服务都运行时，可在 Mac 执行 `npm run test:mac -- general harbor-lights 1 --seek`，静音试播 15 秒并检查前后跳转。

## 许可证

[MIT](LICENSE) · 欢迎通过 [Issues](https://github.com/guobo-player/guobo/issues) 反馈问题。请附上平台、复现步骤和示例剧目，提交前移除账号信息和私人播放地址。
