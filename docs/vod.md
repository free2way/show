# 从片源接口到分集地址

流光 TV 使用两种地址。片源接口返回电影和剧集的 JSON 数据，分集地址由片源提供，通常是 HLS 播放清单。片源能搜索到片名，并不保证每集都能在浏览器解码。请仅使用有权访问的来源。

## 本机获取

建议使用 Node.js 24，在项目根目录运行以下命令。

```sh
npm ci
npm run vod:refresh
npm run vod:links
npm run build
npm start
```

更新器读取 [the1323/tvbox](https://github.com/the1323/tvbox) 的 [GitHub Pages 订阅](https://the1323.github.io/tvbox/tv.json)，获取失败时尝试 [raw 备份](https://raw.githubusercontent.com/the1323/tvbox/main/tv.json)。它仅处理 [reviewed 列表](../docker/tvbox.mjs) 内的来源，逐个验证接口与 HLS 清单。脚本使用现有的订阅数据，不运行上游的全网发现程序或插件。

- `docker/data/status.json` 记录检测时间、主备接口和失败次数。Node 服务每次获取片源列表时都会读取快照。
- `docker/data/tv.json` 是筛选后的 TVBox 配置。网页服务还通过 `/api/tvbox/tv.json` 提供订阅，会遵循服务端的候选源开关。
- 想自动更新时，在另一个终端运行 `npm run vod:watch`。启动后立即检查，正常间隔 6 小时，整轮异常后 1 小时重试。请避免两个更新进程同时写同一目录。
- 需要更换快照目录时，给更新器和服务端设置相同的 `LUMA_VOD_DIR`。需要试用国内解析时，分别设置 `LUMA_CN_DNS=1`。这些开关只作用于应用进程。

如果只需要固定来源，可以在首次配置时运行 `cp -n sources.example.json sources.json`，随后编辑 `sources.json`。已有的同名或同址手动配置优先。订阅与手动来源可以同时使用。固定来源的筛选依据和基准记录见 [片源抽测](../SOURCE_BENCHMARK.md)。

## 查询一部剧

先从 `npm run vod:links` 的列表中选取可用的片源名。以下命令中的来源和片名是示例。命令行只访问点名的片源，列为候选的来源也可以显式选择。

```sh
npm run vod:links -- 厂长资源 真探第一季
npm run --silent vod:links -- 厂长资源 真探第一季 --urls
npm run --silent vod:links -- 第一资源 --browse 电影 1 --urls
```

默认只打印片名、年份、线路、集名和媒体主机。加 `--urls` 才会打印完整地址，结果位于各条记录的 `lines[].episodes[].url`。地址可能带有时效参数，请勿把输出提交到公共仓库。命令不会下载视频。返回多条时，请核对标题、年份和集数。

[命令行实现](../scripts/vod-links.mjs) 与 [应用服务](../server.mjs) 共用以下流程。

1. 可搜索来源使用 GET 请求，在接口上添加 `ac=detail` 和 `wd=片名`。仅浏览来源先用 `ac=list&pg=1` 读取分类，再使用 `ac=detail&t=分类编号&pg=页码`。分类编号由各站定义。
2. 从 `list[]` 读取影片，按 `$$$` 拆分 `vod_play_from` 与 `vod_play_url`，按相同下标配对线路名和分集列表。每条线路按 `#` 拆集，再按第一个 `$` 分离集名和播放地址。
3. 应用通过 `/api/sources` 取得片源 ID，使用 `/api/search?id=片源ID&q=片名` 或 `/api/browse?id=片源ID&kind=电影&pg=1` 查询。请求参数要做 URL 编码。若开启认证，请在已登录的会话里使用。点播分片由浏览器直接访问。
4. [播放器](../src/Player.tsx) 优先使用 hls.js，失败时尝试其他来源的同一集。网页播放器的跨域、编码、超时、跳转和续播情况需要实播验证。

## Docker 部署

以下命令在 Linux 的仓库根目录运行。准备 Docker Compose、Node.js 和受信任的 HTTPS 证书。默认容器进程使用 UID 1000，需能写入更新目录并读取配置文件。证书的 SAN 需包含访问主机和健康检查用的 `127.0.0.1`。

```sh
mkdir -p docker/data private media
cp -n sources.example.json sources.json
npm ci
npm run build
docker pull node:22.23.4-bookworm-slim
docker compose -f docker/compose.vod.yaml up -d --wait updater
docker compose -f docker/compose.vod.yaml logs --tail 20 updater
```

将证书、私钥和独立的访问口令分别放入 `private/server.crt`、`private/server.key`、`private/password`。在同一终端继续执行以下命令。

```sh
export LUMA_TVBOX_DIR="$PWD/docker/data"
docker compose -f compose.yaml -f docker/compose.tvbox.yaml up -d --build --no-deps --wait web
```

默认访问 `https://127.0.0.1:3443/`，用户名为 `luma`。局域网部署可以通过项目的 `.env` 指定 `LUMA_BIND` 和 `LUMA_PORT`。若要持久化快照挂载，可将 `LUMA_TVBOX_DIR` 也写入 `.env`，并把 `docker/compose.tvbox.yaml` 合并到本地 `compose.override.yaml`。独立更新服务没有对外端口，Web 容器只读挂载快照。无需改变 Docker 全局代理、DNS 或宿主机路由。

## 更新与排查

[更新器](../docker/vod-refresh.mjs) 要求上游编号唯一、类型和搜索权限符合预期、接口路径保持一致。验证通过后才发布新的主地址，最多保留一个复测可用的备用地址。新增片源要补充来源编号、接口、搜索权限和允许的媒体域名，再运行测试。整个检测过程失败会保留旧快照，超过 72 小时的快照将被忽略。

- `not-listed` 表示来源缺失、重复或权限改变。检查上游 `sites` 条目。
- `probe-failed` 表示接口或清单验证失败。可以查看状态文件，再用可用来源测试同一片名。
- 接口返回空结果时，尝试短片名、不同季名或分类浏览。
- `npm run check:sources -- docker/data/tv.json` 可检查订阅内的搜索接口。安装 Chrome 后可用 `npm run benchmark -- docker/data/tv.json 星际穿越` 进行浏览器实播抽测。两个命令都可能请求订阅内未在浏览器中勾选的来源。
