# 灵感库数据源

画布右上角「资产库」下方打开「灵感库」。默认展示精选，团队有 Nano Banana 3 验证记录的案例优先。点击「用同款」会带入提示词，允许修改后再生成。灵感库里的模型标签不会切换你的生图配置。

## 可编辑图表

「图表」分类使用插件内置的中英文布局模板，支持离线浏览、收藏、拖放和下载。模板在本地生成原生 Excalidraw 元素，无需生图模型。图表收藏与图片案例共用「我的收藏」。下文的外部图片索引仅用于图片案例。

想用自己的内容画同类图表，可从卡片「复制提示词」，或在「详情」里查看完整的绘图提示词。点击「填入对话」会将文字追加到 DSH 草稿末尾。按需替换角色、步骤、日期或指标，再手动发送。默认提示词要求在新画布上绘图。想直接复用原图，可点「插入图表」。

## 发布索引

插件自带 [awesome-gpt-image-2](https://github.com/freestylefly/awesome-gpt-image-2) 的主索引和许可，编号空间为 community。上游仅提供部分案例的原帖，缺失时回到仓库对应案例。请遵循[第三方内容说明](https://github.com/freestylefly/awesome-gpt-image-2/blob/main/README.zh-CN.md)和原作者许可。仓库 MIT 许可不保证第三方作品能用于商业用途。

[DSH 官方灵感库](https://github.com/dake6767/dsh-image-gallery) 的来源标识沿用 `official`，原有收藏与作品来源仍然有效。首次打开从[随包索引](../assets/gallery/official.json)读取，刷新成功后使用[远程索引](https://raw.githubusercontent.com/dake6767/dsh-image-gallery/main/gallery.json)的本地缓存。插件自带咖啡价签、山谷列车和茶山贴纸的原图，其他图片首次查看需要联网。清理图片缓存后，三张随包原图仍可离线使用。

维护者在独立仓库的 main 分支更新 `gallery.json` 和 `images/`。官方索引必须带有 totalCases，图片路径使用 `images/文件名.jpg` 等相对路径，文件名限英文字母、数字、连字符或下划线，格式支持 JPEG、PNG、WebP。imageRevision 填写原图 SHA-256 的前 16 位小写十六进制字符。插件用它校验下载内容并判断是否可以使用随包图片。新增图库内容无需重新发布插件。

首批 15 个 Nano Banana 3 案例使用独立改写的提示词生成，保留灵感来源链接。搜索「创意变体」可找到三张换题材的样图。搜索「上新构图」「卖点排版」或「标题穿插」可分别对照每组的两版设计。

茶山贴纸、服务图标和锦鲤海报的示例均为透明 PNG。要复现透明效果，点「用同款」后请在生图面板选择「透明背景」。锦鲤海报适合放在浅色底上查看。

「已验证」表示使用所列模型和提示词实际生成过示例图。示例均为平面图，可编辑文字与图层需要另行拆分。请只为实际验证的模型加实测标记。

用户可在 `$DSH_HOME/excalidraw-canvas/gallery-sources.json` 注册其他索引。未设置 DSH_HOME 时使用主目录下的 `.dsh`。以下示例的远程地址需换成自己发布的地址，或移除该行。

```json
{
  "sources": [
    { "id": "studio", "title": "工作室", "index": "studio/gallery.json" },
    { "id": "posters", "title": "公开海报", "index": "https://example.org/posters/gallery.json", "public": true }
  ]
}
```

本地索引相对于配置文件解析，也可使用绝对路径。图片使用索引所在目录或其子目录中的 PNG、JPEG、GIF、WebP。远程图片相对于索引地址解析，须同源且不重定向。只注册可信来源，避免在地址中写入密钥。自定义内容默认不能外发翻译。仅对允许翻译的公开内容设置 `public` 为 true。配置的内容在本机工作区间共享。

## 最小样例

下面的索引新增一张海报，并为社区编号 550 的案例补充适配提示词。将自己的图片保存为同目录下的 poster.png。适配版本没有单独图片时仍显示原图和明确提示。

```json
{
  "cases": [
    {
      "id": "moon", "title": "月夜海报", "image": "poster.png",
      "prompt": "一轮明月倒映在浅滩上，画面上部留白",
      "category": "海报", "styles": ["水墨"], "scenes": ["节日"],
      "tags": ["月亮"], "topics": ["中秋"], "featured": true,
      "recommended": ["gemini-nano-banana-3"], "author": "工作室"
    }
  ],
  "variants": [
    {
      "id": "storyboard", "target": "community:550",
      "model": "gemini-nano-banana-3", "verified": false,
      "prompt": "在一张竖版设定板上安排角色设定和十二格连续动作分镜"
    }
  ]
}
```

- 同一来源内的案例、版本共用一组唯一编号。来源与条目编号使用英文字母、数字、下划线和短横线。保持编号稳定，收藏和版本使用「来源:编号」关联。
- 案例必填 id、title、image、prompt。版本必填 id、target、model、prompt，选填 image。两者均可填 author、sourceUrl、usage 和 published。设 published 为 false 可撤下对应条目。
- 案例的 model 表示原图模型，留空显示未知。recommended 和 verifiedModels 是模型标识数组。案例或版本的 verified 仅适用于自身 model。模型匹配采用具体模型标识，支持 Nano Banana 3 和 nano-banana-3 作为 gemini-nano-banana-3 的别名。
- 分类 category 为字符串。styles、scenes、tags、topics 使用字符串数组。featured 和 pinned 为布尔值，weight 为数值，date 使用带时区的 ISO 日期。优先置顶，其次按权重和日期降序排列，未指定则沿用来源顺序。精选推荐先展示已验证的 Nano Banana 3 案例。
- 可以用空数组明确发布空索引。提供 totalCases 时它必须等于 cases 的条目数（含标为下架的记录）。
- 如果替换了图片但保留原地址，更新该条目的 imageRevision 字符串以区别缓存版本。每天首次打开时后台检查更新，或用「刷新灵感库」立即同步。失败时保留最近成功的数据。「清理图片缓存」只移除灵感库图片副本。
