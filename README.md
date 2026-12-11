# <img src="icon.png" alt="" width="32" height="32"> 复制到剪切板

作者 **Mystara**

在 Bilibili、抖音和 YouTube 播放页点击一次，把当前视频的播放地址复制到剪贴板，再粘贴到 VRChat 世界中的播放器。B 站和抖音复制带音视频轨的 MP4 直链，YouTube 复制标准观看链接。

**[安装或更新正式版](https://raw.githubusercontent.com/TSFAJR/bilibili-youtube-clipboard/main/bilibili-youtube-clipboard.user.js)** · **[下载油猴导入包（ZIP）](https://github.com/TSFAJR/bilibili-youtube-clipboard/releases/latest/download/bilibili-youtube-clipboard.zip)**

## 安装

1. 在浏览器中安装并启用 [Tampermonkey（油猴）](https://www.tampermonkey.net/)。
2. 点击上方「安装或更新正式版」，在油猴确认页点击「安装」或「更新」。已安装旧版的用户也可以从这里更新。
3. 刷新已经打开的视频页，让新脚本生效。

如果点击链接后停在英文 **Script Installation** 中转页，下载上方的 ZIP，打开油猴 **管理面板 → 实用工具 → 从 ZIP 文件导入**，选择下载的压缩包，勾选「复制到剪切板」并确认导入。压缩包可以直接导入，无需解压。[油猴导入说明](https://www.tampermonkey.net/faq.php?locale=zh&q=Q106)

## 使用

| 平台 | 在哪里点 | 剪贴板里的内容 |
| --- | --- | --- |
| Bilibili | 普通 BV 或 av 视频页，播放器下方的分享键旁。多 P 投稿先切到需要的分 P | 当前分 P 的单文件有声 MP4 直链 |
| 抖音 | 推荐页右侧收藏星标上方的「复制」，或作品详情页分享键旁的「复制」 | 当前公开视频通过验证的 v11 有声 MP4 直链 |
| YouTube | 普通视频和播放列表在播放器下方操作栏，Shorts 在侧边分享键旁。紧凑布局显示复制图标 | 当前视频的 `https://www.youtube.com/watch?v=视频ID` |

看到绿底白字的 **已复制** 后，把地址粘贴到播放器的 URL 输入框。失败时会用红底白字显示原因。如果媒体校验失败，剪贴板会保留之前的内容。B 站和抖音的 CDN 直链有时效，旧链接失效时，回到原作品再复制一次。

## 工作原理

### Bilibili

脚本从页面地址读取 BV 或 av 编号和分 P 序号，通过 `/x/player/pagelist` 找到该分 P 的 `cid`，再向 `/x/player/playurl` 请求 MP4。它从较高清晰度开始，必要时尝试备用地址和较低清晰度。候选地址须为单段，返回的时长须覆盖当前分 P；如果平台只提供多段、分轨或试看内容，脚本会提示原因。

### 抖音

脚本从详情页地址或推荐流中当前可见的视频卡片识别作品 ID。点击时，它临时加载该作品的抖音官方嵌入播放器，从视频元素中读取 HTTPS 媒体地址，再核对消息来源、播放器窗口和作品 ID。这样即使推荐页的视频元素使用仅在当前页面有效的 `blob:` 地址，也有机会取得可在外部使用的 CDN 地址。官方播放器未返回可用地址时，脚本会提示失败。

**抖音只复制 v11 地址。** 脚本从官方播放器给出的地址中筛选 `v11.douyinvod.com` 和 `v11-*.douyinvod.com`，优先验证 `v11-weba.douyinvod.com`，保留原始域名和签名。若先出现其他节点，脚本会短暂等待备用地址。一次点击最多向播放器取址 3 轮，提示会显示当前轮次。节点由抖音分配。如果三轮都只返回其他节点，脚本会提示「抖音本次未提供 v11 地址」，并保留原剪贴板内容。

找到 v11 地址后，脚本先读取最多 64 KiB 文件头。如果轨道信息位于这段范围内，一次请求即可读到。每次读取文件片段限时 12 秒。某次读取超时后，会继续尝试其他候选地址，优先验证新地址。同一超时地址最多再试一次。每次等待官方播放器最多 20 秒，整次操作共用 45 秒总时限。

超时后按钮恢复可点。如果已经进入写入阶段，油猴超过 5 秒仍未确认，脚本会提示先粘贴检查。浏览器暂停后台标签页期间，超时提示可能延后到页面恢复运行时出现。

### MP4 校验与视频切换

抖音的站内播放器能读到文件时，外部播放器仍可能收到 HTTP 403。脚本优先在独立的浏览器 Worker 中匿名读取文件头、轨道信息和文件末尾。Worker 使用独立来源，要求 CDN 允许跨域读取和查看文件范围。若浏览器无法启动 Worker、读取无响应或无法看到跨域响应，脚本会在该片段剩余的时限内使用油猴后台读取。这条兼容路径使用已有的 `douyinvod.com` 权限。

两种方式都要核对 HTTP 206、字节范围、文件大小和音视频轨。若 CDN 明确返回 403，脚本会记录该地址被拒绝，并按上面的规则处理其他官方候选地址。最终失败时显示红色提示并保留剪贴板。校验反映复制当时、当前网络的可读性。

B 站和抖音共用一套校验。脚本不携带 Cookie 和页面来源信息，向 CDN 发起 HTTP Range 请求，只读取检查所需的文件片段。收到 `206 Partial Content` 后，它检查 MP4 的 `moov → trak → mdia → hdlr` 结构，确认同时存在视频轨（`vide`）和音轨（`soun`），才调用油猴的 `GM.setClipboard`。解析期间切换作品或分 P 会取消旧请求，避免把上一条视频写进剪贴板。

### YouTube

脚本从普通观看页的 `v` 参数或 Shorts 路径中取出视频 ID，生成标准 `watch` 地址。播放列表、时间戳和分享追踪参数会被移除，由 VRChat 客户端解析当前视频。[VRChat 播放器文档](https://creators.vrchat.com/worlds/udon/video-players/)

## 已复制，但 VRChat 播放失败

先重新复制一条新链接。如果播放器提示 `AccessDenied`，检查实际视频域名是否在允许列表中。对于非受信任域名，观看者需要开启 **Allow Untrusted URLs**；在 Public 和 Group Public 实例中，世界作者还需要把该域名加入世界的 **Video Player Allowed Domains**。[VRChat 视频域名规则](https://creators.vrchat.com/worlds/udon/video-players/www-whitelist/)
