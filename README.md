# 流光 TV

本机使用 Node.js 24。首次运行依次执行 `npm ci`、`npm run build`、`npm start`，然后打开 [本机首页](http://127.0.0.1:3000/)。修改前端后需要重新构建，修改服务端代码后需要重启。开发时可用 `npm run dev`。

## 获取点播地址

运行 `npm run vod:refresh` 获取订阅，完成后运行 `npm run vod:links` 查看可用来源。用 `npm run vod:links -- 厂长资源 真探第一季` 查看匹配结果和集数。需要完整分集地址时追加 `--urls`。只想使用手动配置时，复制 `sources.example.json` 为 `sources.json`，保留需要的条目即可。

[点播获取、验证和 Docker 部署指南](docs/vod.md) 包含上游地址、接口参数、分集解析、定时更新和故障排查方法。生成的订阅、访问凭据和本地片源配置都不进 Git。

## 片源与隐私

- 原有片源仍由本机的 `sources.json` 控制。支持名称和地址数组、TVBox 可搜索的 type 1、LibreTV 的 sources 数组、LunaTV 的 api_site 字典和 [PandaTv 的 play-sources.json](https://github.com/7788dev/PandaTv/blob/master/resources/play-sources.json) 内启用的 HTTP 接口。只读取配置数据，不执行第三方脚本或 JAR。自动更新由独立命令启动。
- [候选配置](sources.candidates.json)包含从 [WDXwang/maccms-source-checker](https://github.com/WDXwang/maccms-source-checker/blob/main/output/tvbox.json) 筛选的厂长与金鹰，以及原有 [ljfbin2/tv-sources](https://github.com/ljfbin2/tv-sources/blob/main/sources.json) 快照中的量子、非凡和暴风。详见[浏览器播放抽测](SOURCE_BENCHMARK.md)。GitHub 收录不能证明内容分发权，使用前应核实授权和来源可信度。
- 本机点击头像，进入「媒体库与设置」中的「聚合搜索」，可逐个开启候选源。默认关闭，选择只存在本浏览器，不随备份导入。启用后，提交搜索或打开需要匹配的影片详情会将关键词发给对应服务。测速只请求已启用来源的列表接口。暂停历史记录不会阻止联网。
- 要从服务端彻底移除候选源，设置 `LUMA_CANDIDATES=0` 再启动。浏览器内的开关只控制客户端行为。设置访问口令后服务端默认不载入候选配置，确需载入时设置 `LUMA_CANDIDATES=1`。
- 片单、备份和观看记录可能包含完整播放地址，请妥善保管。既有历史记录仍可从历史页打开。新版为来源分配稳定 ID，旧版仅来自在线搜索的条目在重新搜索时可能需要重新关联收藏或进度。

## 电视直播

打开「直播」即可观看，首次进入默认静音，可以在播放器内打开声音。可按央视、卫视和收藏筛选，或输入台号、台名、类型（如「新闻」）搜索。上下台按钮按当前列表切换。星标保存在本浏览器，随备份导出和恢复。直播不写入点播历史。

首版从 [wpc6666/tvbox-live 的 live.m3u](https://github.com/wpc6666/tvbox-live/blob/main/live.m3u) 静态筛选了 39 个频道、64 条线路。部分线路共用同一 CDN 的 HTTP 和 HTTPS 服务，不能保证独立容灾。没有自动订阅、加载 JAR 或执行第三方代码。第三方源的可用性会变化，使用时请核实授权。

- 频道清单位于 `docker/live-channels.mjs`，更新时保留已有频道 ID，按偏好排列地址。仅支持返回同源同目录下 MPEG-TS 分片的普通 HLS 直播清单。验证时需检查播放序号推进、视频解码和声音。清单返回成功仍可能是音频台或静态内容。
- `/api/live` 与应用共用登录保护和端口。服务端只接收预设线路编号和短期分片路径，不接受任意地址或重定向。直播流量通过应用服务器，部分上游连接使用明文 HTTP。首播或缓冲超时约 12 秒时会尝试下一条线路，全部失败后可手动重试。

## 在线片库

首页加载已启用站点的近期片目，按来源标注的年份和更新时间排序。页面可见时每 5 分钟检查一次，外部服务异常时可回退至一小时内的缓存或内置片库。片源时间不代表院线上映日期。电影页保留原本的 50 部内置影片，按各站子分类分页补充，点击「加载更多」继续浏览。计数对应当前已加载且符合筛选条件的条目。

示例配置使用红牛、魔都、无尽、iKun、360、最大进行浏览和搜索。索尼的目录可用，但关键词查询抽检失败，配置为 `browseOnly: true`，只用于浏览。来源参照 [LunaTV-config](https://github.com/hafrey1/LunaTV-config/blob/main/jin18.json) 与 [TVBox 目录](https://github.com/fswws/tvbox-source/blob/main/vod/dom_1.json) 中的 JSON 站点手动筛选。应用不会加载这些仓库的脚本。

首页和分类页会请求在线目录和海报。打开详情会尝试补充同片线路。播放器在当前页面会话内按实际起播表现调整默认顺序，失败线路短时降级。同集有备用线路时，首次无进展 7 秒尝试换线。只测清单能否读取和是否支持跨域，无法保证媒体分片、长时间播放及各地区网络表现。

## 初版静态片目对比（历史记录）

每个来源使用相同的五部首页影片，逐个查询片名。表中耗时是本次成功返回并解析搜索数据的中位数。自动合并允许作品 ID 一致且年份差一年的记录，因此可能高于同名同年的计数。

| 来源 | 同名同年且含 HTTPS 媒体候选 | 自动合并 | 搜索中位耗时 |
| --- | ---: | ---: | ---: |
| 魔都 | 5/5 | 5/5 | 266 ms |
| 360 | 2/5 | 3/5 | 434 ms |
| 非凡资源 | 5/5 | 5/5 | 203 ms |
| 量子资源 | 5/5 | 5/5 | 437 ms |
| 暴风资源 | 5/5 | 5/5 | 566 ms |

这五部样本无法代表全片库，未下载或播放候选源视频。跨域、时效、地区限制和播放质量仍需使用获授权的样片核验。

## 运行和验证

| 命令 | 范围 |
| --- | --- |
| `npm test` | 本机单元与接口测试，无需 dist |
| `npm run build` | 类型检查和生产构建 |
| `npm run test:browser` | 构建后运行。需要 Chrome，使用独立浏览器、模拟来源和内置样片，阻止页面外部请求 |
| `npm run check:sources -- sources.json sources.candidates.json` | 主动联网检查指定文件内所有来源的片目信息，包括在浏览器中未勾选的候选源。省略文件名时只读 sources.json |
| `npm run benchmark -- sources.candidates.json 沙丘2 星际穿越` | 用独立 Chrome 实际请求该文件中可搜索来源的媒体，测量首帧、连续播放及跳转。请仅指定信任且有权访问的片源。每行输出一个 JSON 结果。可设 ROUNDS=2 重复采样，PARALLEL=1 串行测量 |

本地媒体放在 `media/` 下。索引按需更新，最长缓存约 30 秒，可在设置中手动刷新。同名字幕使用 VTT 格式，例如 `第01集.zh.vtt`。

## 受控试用

### Docker 局域网部署

在项目根目录运行 Docker Compose，默认只监听 `127.0.0.1:3443`。服务登录用户为 `luma`。将独立的访问口令放在 `private/password`，证书和密钥放在同一目录。完整部署步骤见[点播指南](docs/vod.md#docker-部署)。

#### TVBox 点播订阅

可以在 `/app/tvbox-vod` 运行独立的 `updater` 容器，订阅 [the1323/tvbox 的 tv.json](https://github.com/the1323/tvbox/blob/main/tv.json)。使用流光 TV 的 Node 更新程序，只跟踪已审核来源的接口域名变化，不执行上游 Python 找源程序、插件或 JAR。更新器不开放宿主机端口，流光 TV 只读挂载其 `data/` 目录。登录后访问 `/api/tvbox/tv.json` 可查看筛选后的 TVBox 配置。该接口使用与应用相同的认证。

- 厂长、如意支持搜索和分类。第一、无尽无水印、无水印、西瓜只参与分类浏览。第三方“爱奇艺资源”作为候选源，需在「片源与设置」开启。原有同名或同地址的片源优先。
- 启动时和每 6 小时检查一次上游订阅。对已有 7 个来源，保持编号、分类路径和搜索权限，自动识别 HTTPS 域名变化。更新器只向公网 IPv4 地址发起接口请求，校验证书，并检查本地认可的播放域名和 HLS 清单。新增站点或播放域名需要单独审核。定时检查不解码视频。
- 新地址通过测试后优先使用，之前的地址通过复测后保留一个作备用。主地址超时、网络故障或接口响应格式错误时，流光 TV 对搜索、浏览和测速请求自动尝试一次备用地址。正常的空搜索结果不会重复请求。播放器仍按同集线路切换，接口备用地址无法修复已失效的媒体分片。
- 连续两轮未收录或主备均失败的片源暂停发布，恢复后自动加入。整轮失败保留上次结果，1 小时后重试。流光 TV 忽略超过 72 小时的快照，订阅配置只公开每个来源当前的主地址。
- 在 `/app/tvbox-vod` 运行 `docker compose ps updater` 和 `docker compose logs --tail 30 updater`。查看 `data/status.json` 的 `routes` 核对主备地址，`results` 中的 `fallback` 表示新地址未通过复测，`not-listed` 表示上游未提供唯一且权限一致的条目，`invalid-address` 表示地址不符合规则。
- 部署文件来自 `docker/compose.vod.yaml`（服务器上为 `/app/tvbox-vod/compose.yaml`），同目录需要 `source-fetch.mjs`、`vod-refresh.mjs`、`tvbox.mjs` 以及 UID 1000 可写的 `data/`。使用已缓存的 Node 镜像。流光 TV 目录的 `compose.override.yaml` 对应 `docker/compose.tvbox.yaml`。单独更新时分别指定 `updater` 或 `web` 并使用 `--no-deps`。不需要修改主机的 DNS、代理或路由。

#### 国内解析优先试用

在服务器部署目录的 `.env` 中设置 `LUMA_CN_DNS=1` 后，流光 TV 会优先用 DNSPod 的 HTTPS 接口解析片源域名，失败时尝试阿里 DNS。只有域名会发给解析服务，片名仍只发送给相应片源。服务按原域名验证 TLS 证书，尝试连接解析得到的公网 IPv4 地址。两个解析服务都不可用、连接失败或未收到成功状态码时，在剩余请求时限内回退到原网络。已开始传输的响应不会重放。

该开关仅作用于流光 TV 进程。上述回退策略用于服务端的 HTTPS 片库、搜索和测速请求。直播开启时使用同一组国内解析服务，关闭时使用系统解析，均要求结果为公网 IPv4，否则线路失败。海报、预告和点播分片仍由终端浏览器访问。DNS 选择不保证 CDN 节点在境内，也不能控制网关的透明转发。容器内的系统 DNS 保持原样，因此单独运行 nslookup 不能验证应用的解析路径。

如需关闭国内解析，在服务器 `.env` 中将 `LUMA_CN_DNS` 改为 `0`，执行 `docker compose up -d --no-build --no-deps --wait web`。未设置时默认关闭。独立部署需同时复制 `docker/*.mjs` 和 `server.mjs`。

在服务器部署目录执行 `docker compose ps` 查看健康状态，执行 `docker compose logs --tail 50 web` 检查日志。媒体目录 `media/`、片源配置 `sources.json` 和 `private/` 均只读挂载。容器以 UID 1000 运行。如果替换了挂载的配置文件，请执行 `docker compose up -d --no-build --force-recreate --wait web`。

更新时先在开发机执行 `npm run build`，将 `dist/`、`Dockerfile`、`.dockerignore`、`compose.yaml`、`server.mjs`、`sources.candidates.json` 和 `docker/` 同步至服务器部署目录，保留服务器的 `.env`、`compose.override.yaml`、`private/`、`sources.json`、`docker/data/` 与 `media/`。修改服务器 `.env` 中的 `LUMA_TAG` 为新版本，再执行 `docker compose up -d --build --wait`。需回退镜像时改回之前的标签并执行 `docker compose up -d --no-build --wait`。

容器从 `private/server.crt` 和 `private/server.key` 读取证书和密钥。健康检查验证 HTTPS 首页和片源列表，因此证书的 SAN 需包含 127.0.0.1 及实际访问地址。容器口令从文件读取。下文的环境变量口令方式适用于直接运行 Node 服务。

### 直接运行 Node 服务

默认生产服务器只接受本机请求。对外访问必须配置环境变量 `LUMA_PASSWORD`，用户名为 `luma`。通过进程管理器注入独立的强口令，保留回环监听，使用 HTTPS 反向代理。只对外暴露 HTTPS 入口，保留 Authorization 请求头。不要公开 Vite 开发或预览服务。

这是共享口令模式，所有通过认证的访客都可读取整个本地媒体库。多人公开发布前应隔离私人媒体，并在网关按真实客户端限流。应用按直连地址每分钟允许 120 次搜索或测速，经代理时多个用户可能共用额度。每个来源最多 4 个并发上游任务，单个服务进程合计最多 24 个。

[初次审核报告](RELEASE_REVIEW.md)记录开发前的基线。当前仍需完成内容授权核验、移动真机测试、外部视频播放质量验证、负载测试、监控和发布回滚演练。
