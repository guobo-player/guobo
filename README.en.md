<p align="center"><img src="public/kuaibo.png" width="84" alt="Guobo"></p>
<h1 align="center">Guobo · 果播</h1>
<p align="center"><strong>Browse Huangguo or open a video link.</strong></p>
<p align="center"><a href="README.md">简体中文</a> · English</p>
<p align="center">
  <a href="https://github.com/guobo-player">Organization</a> ·
  <a href="#quick-start">Quick start</a> ·
  <a href="#build-for-macos">macOS</a> ·
  <a href="#connect-your-catalog">Catalog API</a> ·
  <a href="https://github.com/guobo-player/guobo/releases">Releases</a> ·
  <a href="LICENSE">MIT</a>
</p>

Guobo is an open-source **MP4 and HLS (M3U8)** player for the web and macOS. Both clients connect to Huangguo by default for search, genre filters, episode selection and continuous playback. The web client also includes a Telegram Mini App player. The player interface is in Simplified Chinese.

**[Watch short dramas on Huangguo](https://hggo.tv/?hg_src=G03)** · Browse by genre and watch for free in your browser. No account or installation required. Ages 18+.

<table>
  <tr><th width="44%">Web · Genre filters</th><th width="56%">macOS · Native playback</th></tr>
  <tr>
    <td><a href="docs/web.png"><img src="docs/web.png" alt="The sample catalog and its genre filters in a browser"></a></td>
    <td><a href="docs/mac.png"><img src="docs/mac.png" alt="The catalog sidebar and player on macOS"></a></td>
  </tr>
</table>

## Highlights

| Task | How it works |
| --- | --- |
| Play a URL | Paste an MP4 or M3U8 link into the search box. On the web, you can also copy the current episode URL or save an M3U playlist. |
| Find a series | Switch between the general and 18+ sections. Each section has its own genres, supplied by the API. Switching sections resets the filter. |
| Keep watching | Playback advances to the next episode and stops at the end of the series or a standalone video. The web player also supports resume, speed controls and picture-in-picture. |
| Use a Mac keyboard | Outside the search field, the left and right arrow keys skip five seconds and resume playback. Scroll the sidebar or switch pages to browse the catalog. |
| Open an episode in Telegram | The Mini App can open a specific episode from the general catalog or hand it off to a local player. |

**[Download for Mac](https://github.com/guobo-player/guobo/releases/latest/download/guobo-macos-arm64.zip)** · Apple silicon · macOS 14 or later · [Release notes and checksums](https://github.com/guobo-player/guobo/releases/latest)

Unzip the download and move 果播.app to Applications. The app opens the online catalog immediately and asks for age confirmation before entering the 18+ section. The build uses an ad hoc signature and has no Apple notarization.

## Quick start

Install Node.js 24.2 or later and npm. Run the following commands in a terminal.

```sh
git clone https://github.com/guobo-player/guobo.git
cd guobo
npm ci
npm run dev
```

Open the [local player](http://127.0.0.1:5296/) and paste a video URL you can access. Playback depends on browser support and the media host's cross-origin settings.

**Local examples.** Start the site with `GUOBO_DEMO=1 npm run dev`. Install FFmpeg with `libx264`, open a second terminal in the project directory and run the following command.

```sh
npm run fixture
```

When the sample server is ready, open **港湾灯火** (Harbor Lights). Seek near the end of episode 1 to watch the player switch from a landscape MP4 to an HLS stream in episode 2. For a portrait example, open **屋顶的小花园** (Rooftop Garden).

The seven fictional titles in both sections use silent test patterns generated on your computer. The media server listens on local port 8991. Press Ctrl+C in its terminal to stop it and remove the temporary videos.

## Build for macOS

Use macOS 14 or later with the Xcode Command Line Tools installed. After running `npm ci`, build and open the app.

```sh
npm run build:mac
open dist-mac/Release/果播.app
```

The build produces an app and a ZIP for the host architecture. The app is ad hoc signed and has not been notarized by Apple. The Mac app reads the catalog from `https://hggo.tv/huangguo/api/` and artwork from `play.hggo.tv`. For local examples, build with `GUOBO_DEMO=1 npm run build:mac` and keep both sample servers running.

## Check for updates

Starting in v0.2.0 the Mac app checks GitHub for a stable release on launch or when the app becomes active, at most once every 24 hours. In the 果播 menu, toggle 自动检查更新 or select 检查更新… to check manually. Automatic notices wait until playback pauses. 下载更新 opens the official release page for manual installation. Users of v0.1.1 need to download this update manually. Catalog and cover changes appear on refresh.

## Connect your catalog

The web player, local demo build for Mac and Mini App use these endpoints. The [online adapter](server/huangguo.mjs) connects the web player to Huangguo by default. See the [sample implementation](server/api.mjs) and [API tests](test/server.test.mjs) for complete requests and responses.

| Request | Purpose |
| --- | --- |
| `GET /api/catalog` | Filter by `scope`, `q`, `genre`, `page` and `sort`. Returns `items`, `genres`, `total` and `pages`. |
| `GET /api/detail` | Pass `id` and `scope` to get the title, starting episode and episode list for each stream. |
| `POST /api/playback` | Pass `id`, `scope`, `number` and `line` in the query string and `backup` in the JSON body. Returns `url` and `hasBackup`. |
| `GET /api/cover/…` | Load the artwork at the path given by the card's `poster` field. |
| `GET / POST / DELETE /api/searches` | Read, submit or remove recent searches. The sample server returns an empty list. |

To use a compatible local service on port 9000, stop the default dev server and run `KUAIBO_API_PORT=9000 npm run dev`. The local demo build for Mac uses port 5296. For deployment, route these API paths to your service on the same origin as the web app.

In demo mode, try the Mini App route at `/mini?id=harbor-lights&ep=1`. Using it inside Telegram requires your own bot, a reachable HTTPS site and reachable media URLs. This repository includes the playback page. You manage your own service, bot backend, media and user data.

### Data and privacy

- Online catalog requests send searches, filters, title IDs and episode numbers to Huangguo as a guest with charging disabled. Your device loads video from the media host. Update checks only request public release information from GitHub. The Guobo service keeps no search history. The browser keeps playback preferences and up to 200 history items locally. Direct URLs can appear in the address bar and history. Keep links with temporary credentials private.
- Catalog requests include `X-Kuaibo-Client` with the value `web`, `macos` or `mini`. This label is for reporting only. Authenticate users independently and disclose your service's data retention practices.
- Frame analysis and overlays run locally and leave the video file unchanged. Cross-origin playback, picture-in-picture and external players may limit overlays.

## Stack and layout

| Directory | Implementation |
| --- | --- |
| [src/](src/) | Vue 3, Vue Router, Vite and hls.js for the browser and Mini App |
| [macos/](macos/) | SwiftUI, AVKit, AVFoundation and JavaScriptCore |
| [server/](server/) · [server.mjs](server.mjs) | Node.js online adapter, sample catalog, artwork and static file server |
| [tools/](tools/) · [test/](test/) | Local FFmpeg fixtures and Node.js tests |

## Build and test

```sh
npm test
npm run build
npm start
```

Stop the dev server before running `npm start`. It serves the built web app and online catalog API on port 5296 by default. With both local demo servers running, use `GUOBO_DEMO=1 npm run test:mac -- general harbor-lights 1 --seek` on a Mac to play 15 seconds of muted video and verify seeking in both directions.

## License

[MIT](LICENSE) · To [report an issue](https://github.com/guobo-player/guobo/issues), include your platform, reproduction steps and a sample title. Remove account details and private playback URLs first.
