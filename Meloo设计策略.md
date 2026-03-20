# Meloo

# **项目分发策略的三层设计**

## **一、内容能力层：让高格式内容在低能力平台上优雅降级**

**第一层：富文本层**
适用于支持复杂排版的平台，例如微信公众号等。可包含标题层级、加粗、引用、分割线、图片混排等能力。

**第二层：结构化文本层（Markdown-like）**
适用于大多数支持基础结构化排版的平台。保留标题、列表、引用、代码块、段落等核心结构。

**第三层：纯文本层**
适用于仅支持普通文本输入的平台。自动移除复杂样式，仅保留正文、换行和最基本的信息结构。

核心目标是：
**同一份母稿，可以根据平台能力自动降级，而不是强行复制。**

---

## **二、平台适配层：让同一份内容在不同平台变成更合适的版本**

不同平台之间的差异，不只是“支不支持富文本”这么简单，更在于它们对内容表达方式和发布结构都有不同要求。
 因此，在内容完成格式降级之后，还需要进一步根据平台特性生成对应版本。

平台适配层可以进一步分为两个部分：

### **1. 内容适配：解决“这篇内容在这个平台上应该怎么说”**

不同平台对标题风格、开头方式、段落节奏、标签表达、语气和结尾方式都有不同偏好。
 因此，同一份母稿在进入不同平台时，往往不能只是原样复制，而需要根据平台语境进行调整。

内容适配主要负责：

- 调整标题长度与表达方式
- 决定是否生成摘要或导语
- 控制段落长短与小标题密度
- 调整语气、信息密度和表达风格
- 调整标签数量、形式与位置
- 控制 CTA 的强弱和呈现方式
- 在长文平台、短文平台、动态流平台之间生成不同长度的内容版本

例如，同一篇母稿：

- 在 **note** 上，可以保留更完整的表达、更柔和的标题和更强的专栏感
- 在 **头条号** 上，可以生成更偏信息流风格的标题、更短的导语和更强的信息密度
- 在 **微博或纯文本动态平台** 上，则可能只保留核心观点，压缩为短文本版本

### **2. 结构适配：解决“这篇内容在这个平台上应该怎么装进去”**

除了表达方式，不同平台在发布结构上也有明显差异。
 有的平台要求必须有标题，有的平台更依赖封面和摘要，有的平台允许配图或多图，有的平台则只适合纯文本或简单图文。因此，在内容适配完成之后，还需要根据平台的发布规则和字段要求，对内容结构进行进一步调整。

结构适配主要负责：

- 判断是否必须生成标题
- 判断是否需要封面图
- 判断是否需要摘要、导语或描述字段
- 决定是否保留引用、分割线、图片说明等结构
- 判断是否允许正文配图、多图或无图发布
- 判断是否保留小标题、列表、代码块等结构元素
- 将内容映射到平台所需的字段中，例如标题、摘要、正文、标签、封面等

核心目标是：
 **不是只解决“能不能发”，而是进一步解决“到了这个平台，最适合发成什么样，以及应该以什么结构发出去”。**

---

## **三、发布执行层：采用混合发布策略**

**1. 已登录态 + 内部 API 方式**
利用用户浏览器里已经登录的平台状态，用 cookie / token 去请求平台网页自己在用的非公开接口。
这里的意思就是：**不走页面按钮，而是直接“发请求”完成保存或发布。**

**2. DOM/UI 方式**
插件直接在目标平台网页里操作页面元素，比如把标题和正文填进编辑器、点击草稿或发布按钮。
这里的意思就是：**像一个“自动助手”在网页上替用户操作。**

核心目标是：
**优先走更底层、更稳定的方式；必要时回退到 DOM 自动化。**

---

## **总结**

这套设计的核心逻辑是：

- **内容能力层** 负责解决“内容最多能保留到什么程度”
- **平台适配层** 负责解决“同一份内容到了不同平台应该变成什么样”
- **发布执行层** 负责解决“最终通过什么技术方式把内容发出去”

也就是说，你的插件不是简单地把一份内容复制到多个平台，而是先根据平台能力完成格式降级，再根据平台特性生成对应版本，最后通过合适的执行策略完成发布。这样做出来的，才不是一个机械群发工具，而是真正意义上的多平台分发系统。

## **注：真正的“受众”其实不是平台，而是“跨平台工作流”**

这个概念比“用户”更适合你。

因为你做的不是单平台工具，而是一个 workflow product。
 所以你最该识别的是这类人有没有共同 workflow：

- 先写原稿
- 再改标题
- 再调格式
- 再补图
- 再去多个平台手动发
- 再处理每个平台的小差异

如果有这条共同链路，你就能服务多个用户群。
 这时候你研究平台，是为了抽象这条 workflow，而不是为了“接更多平台”。

所以我会建议你内部不要说：

**我们的受众是哪些平台**

而是说：

**我们的产品服务的是“一个内容，多平台发布”的工作流；平台只是这个工作流的出口。**

这个表述会更健康。

# 市场调研

**说明：**

- **占总人口比例** = 平台用户数 ÷ 总人口
- **占社交用户比例** = 平台用户数 ÷ 当地社交媒体用户数
- **口径** 表示这组用户数到底是“月活”“广告可触达人数”“注册会员数”还是“估算值”
- **N/A** 表示这次没有找到足够稳健、可比的国家级公开数据

---

## 一、各市场基础盘

| 国家/地区 | 总人口 | 互联网用户数 | 互联网渗透率 | 社交媒体用户数 | 社交媒体渗透率 |
| --- | --- | --- | --- | --- | --- |
| 中国大陆 | 14.12亿 | 11.10亿 | 78.0% | 10.80亿 | 76.5% |
| 中国台湾 | 2320万 | 2210万 | 95.3% | 1840万 | 79.4% |
| 日本 | 1.23亿 | 1.09亿 | 88.2% | 9700万 | 78.6% |
| 韩国 | 5160万 | 5040万 | 97.4% | 4890万 | 94.7% |
| 美国 | 3.46亿 | 3.22亿 | 93.1% | 2.53亿 | 73.0% |
| 英国 | 6940万 | 6780万 | 97.8% | 5480万 | 79.0% |
| 加拿大 | 4000万 | 3800万 | 95.2% | 3170万 | 79.4% |
| 澳大利亚 | 2690万 | 2610万 | 97.1% | 2090万 | 77.9% |
| 德国 | 8440万 | 7890万 | 93.5% | 6550万 | 77.6% |
| 法国 | 6660万 | 6340万 | 95.2% | 5040万 | 75.7% |
| 印度 | 14.60亿 | 8.06亿 | 55.3% | 4.91亿 | 33.7% |
| 印尼 | 2.85亿 | 2.12亿 | 74.6% | 1.43亿 | 50.2% |
| 巴西 | 2.12亿 | 1.83亿 | 86.2% | 1.44亿 | 67.8% |
| 墨西哥 | 1.31亿 | 1.10亿 | 83.3% | 9300万 | 70.7% |
| 沙特 | 3420万 | 3390万 | 99.0% | 3410万 | 99.6% |
| 阿联酋 | 1120万 | 1110万 | 99.0% | 1130万 | 100.0% |

## 二、平台市场总览矩阵

每个格子的格式统一为：

**用户数｜占总人口比例｜占社交用户比例｜口径：数据类型**

| 国家/地区 | 微信公众号 | 知乎 | 小红书 | 头条号 | note | X | Instagram | LINE | Naver Blog | Brunch Story | LinkedIn | Substack | Medium | Reddit | WhatsApp / Telegram |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 中国大陆 | 9.97亿｜占总人口70.6%｜占社交用户92.3%｜口径：估算公众号关注规模（按微信/Weixin MAU × 关注率推算） | 8140万｜占总人口5.8%｜占社交用户7.5%｜口径：月活用户数（MAU） | 3.00亿｜占总人口21.2%｜占社交用户27.8%｜口径：月活用户数（MAU，行业材料引用官方口径） | 4.10亿｜占总人口29.0%｜占社交用户38.0%｜口径：头条系行业口径月活 | N/A | N/A | N/A | N/A | N/A | N/A | N/A | N/A | N/A | N/A | N/A |
| 中国台湾 | N/A | N/A | N/A | N/A | N/A | 530万｜占总人口23.0%｜占社交用户29.0%｜口径：广告可触达人数 | 1130万｜占总人口48.7%｜占社交用户61.4%｜口径：广告可触达人数 | N/A | N/A | N/A | 380万｜占总人口16.4%｜占社交用户20.7%｜口径：广告工具中的注册会员数 | N/A | N/A | N/A | N/A |
| 日本 | N/A | N/A | N/A | N/A | 7360万｜占总人口59.6%｜占社交用户75.9%｜口径：月活用户数（MAU） | 7090万｜占总人口57.5%｜占社交用户73.1%｜口径：广告可触达人数 | 5750万｜占总人口46.6%｜占社交用户59.3%｜口径：广告可触达人数 | 9700万｜占总人口78.6%｜占社交用户100.0%｜口径：月活用户数（MAU） | N/A | N/A | 490万｜占总人口4.0%｜占社交用户5.1%｜口径：广告工具中的注册会员数 | N/A | N/A | N/A | N/A |
| 韩国 | N/A | N/A | N/A | N/A | N/A | 1000万｜占总人口19.4%｜占社交用户20.4%｜口径：广告可触达人数 | 2360万｜占总人口45.7%｜占社交用户48.3%｜口径：广告可触达人数 | N/A | N/A | N/A | 460万｜占总人口8.9%｜占社交用户9.4%｜口径：广告工具中的注册会员数 | N/A | N/A | N/A | N/A |
| 美国 | N/A | N/A | N/A | N/A | N/A | 1.04亿｜占总人口30.1%｜占社交用户41.1%｜口径：广告可触达人数 | 1.72亿｜占总人口49.7%｜占社交用户68.0%｜口径：广告可触达人数 | N/A | N/A | N/A | 2.50亿｜占总人口72.3%｜占社交用户98.8%｜口径：广告工具中的注册会员数 | N/A | N/A | N/A | N/A |
| 英国 | N/A | N/A | N/A | N/A | N/A | 2290万｜占总人口33.0%｜占社交用户41.8%｜口径：广告可触达人数 | 3340万｜占总人口48.1%｜占社交用户60.9%｜口径：广告可触达人数 | N/A | N/A | N/A | 4500万｜占总人口64.8%｜占社交用户82.1%｜口径：广告工具中的注册会员数 | N/A | N/A | N/A | N/A |
| 加拿大 | N/A | N/A | N/A | N/A | N/A | 1070万｜占总人口26.8%｜占社交用户33.8%｜口径：广告可触达人数 | 1980万｜占总人口49.5%｜占社交用户62.5%｜口径：广告可触达人数 | N/A | N/A | N/A | 2700万｜占总人口67.5%｜占社交用户85.2%｜口径：广告工具中的注册会员数 | N/A | N/A | N/A | N/A |
| 澳大利亚 | N/A | N/A | N/A | N/A | N/A | 520万｜占总人口19.5%｜占社交用户25.1%｜口径：广告可触达人数 | 1430万｜占总人口53.2%｜占社交用户68.4%｜口径：广告可触达人数 | N/A | N/A | N/A | 1700万｜占总人口63.2%｜占社交用户81.3%｜口径：广告工具中的注册会员数 | N/A | N/A | N/A | N/A |
| 德国 | N/A | N/A | N/A | N/A | N/A | 2160万｜占总人口25.6%｜占社交用户33.0%｜口径：广告可触达人数 | 3130万｜占总人口37.1%｜占社交用户47.8%｜口径：广告可触达人数 | N/A | N/A | N/A | 2100万｜占总人口24.9%｜占社交用户32.1%｜口径：广告工具中的注册会员数 | N/A | N/A | N/A | N/A |
| 法国 | N/A | N/A | N/A | N/A | N/A | 1550万｜占总人口23.3%｜占社交用户30.8%｜口径：广告可触达人数 | 2660万｜占总人口39.9%｜占社交用户52.8%｜口径：广告可触达人数 | N/A | N/A | N/A | 3400万｜占总人口51.1%｜占社交用户67.5%｜口径：广告工具中的注册会员数 | N/A | N/A | N/A | N/A |
| 印度 | N/A | N/A | N/A | N/A | N/A | 2410万｜占总人口1.7%｜占社交用户4.9%｜口径：广告可触达人数 | 4.14亿｜占总人口28.4%｜占社交用户84.3%｜口径：广告可触达人数 | N/A | N/A | N/A | 1.50亿｜占总人口10.3%｜占社交用户30.5%｜口径：广告工具中的注册会员数 | N/A | N/A | N/A | N/A |
| 印尼 | N/A | N/A | N/A | N/A | N/A | 2520万｜占总人口8.8%｜占社交用户17.6%｜口径：广告可触达人数 | 1.03亿｜占总人口36.2%｜占社交用户72.0%｜口径：广告可触达人数 | N/A | N/A | N/A | 3300万｜占总人口11.6%｜占社交用户23.1%｜口径：广告工具中的注册会员数 | N/A | N/A | N/A | N/A |
| 巴西 | N/A | N/A | N/A | N/A | N/A | 1600万｜占总人口7.5%｜占社交用户11.1%｜口径：广告可触达人数 | 1.41亿｜占总人口66.4%｜占社交用户97.9%｜口径：广告可触达人数 | N/A | N/A | N/A | 8100万｜占总人口38.1%｜占社交用户56.2%｜口径：广告工具中的注册会员数 | N/A | N/A | N/A | N/A |
| 墨西哥 | N/A | N/A | N/A | N/A | N/A | 1690万｜占总人口12.9%｜占社交用户18.2%｜口径：广告可触达人数 | 4880万｜占总人口37.1%｜占社交用户52.5%｜口径：广告可触达人数 | N/A | N/A | N/A | 2600万｜占总人口19.8%｜占社交用户28.0%｜口径：广告工具中的注册会员数 | N/A | N/A | N/A | N/A |
| 沙特 | N/A | N/A | N/A | N/A | N/A | 1570万｜占总人口45.9%｜占社交用户46.0%｜口径：广告可触达人数 | 1690万｜占总人口49.4%｜占社交用户49.6%｜口径：广告可触达人数 | N/A | N/A | N/A | 1100万｜占总人口32.2%｜占社交用户32.3%｜口径：广告工具中的注册会员数 | N/A | N/A | N/A | N/A |
| 阿联酋 | N/A | N/A | N/A | N/A | N/A | 300万｜占总人口26.9%｜占社交用户26.6%｜口径：广告可触达人数 | 760万｜占总人口67.9%｜占社交用户67.3%｜口径：广告可触达人数 | N/A | N/A | N/A | 940万｜占总人口83.9%｜占社交用户83.2%｜口径：广告工具中的注册会员数 | N/A | N/A | N/A | N/A |

**Long_Data（平台明细长表）** 我可以下一条按国家分块直接贴出来。

## 三、平台明细长表

下面是 **Long_Data（平台明细长表）中文版**，我按**国家 / 地区分块**来写。为了可读性，我只贴**有数据或有可用估算**的条目；完全没有稳健公开数据的组合先不展开。整体人口、互联网用户、社交用户基线主要沿用 DataReportal 2025 国家报告；其中 note 采用官方披露的日本 MAU，知乎/小红书/头条号/公众号里有一部分是官方或行业公开口径，一部分是低置信度估算，我会在“数据口径”和“置信度”里标明。([datareportal.com](https://datareportal.com/reports/digital-2025-japan))

## 中国大陆

| 平台 | 平台用户数 | 占总人口比例 | 占互联网用户比例 | 占社交用户比例 | 数据口径 | 置信度 | 备注 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 微信公众号 | 9.97亿 | 70.6% | 89.8% | 92.3% | 估算值 | 低 | 依据微信/Weixin 总体量与公众号使用渗透做近似估算，不等于公众号 MAU |
| 知乎 | 8140万 | 5.8% | 7.3% | 7.5% | 月活用户数（MAU） | 中 | 行业/公司公开材料常见口径 |
| 小红书 | 3.00亿 | 21.2% | 27.0% | 27.8% | 月活用户数（MAU） | 中 | 行业材料引用官方口径较多 |
| 头条号 / 今日头条内容生态 | 4.10亿 | 29.0% | 36.9% | 38.0% | 行业口径月活 | 中 | 更接近头条内容生态/主端月活，不完全等于“头条号创作者后台月活” |

## 中国台湾

| 平台 | 平台用户数 | 占总人口比例 | 占互联网用户比例 | 占社交用户比例 | 数据口径 | 置信度 | 备注 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| X | 530万 | 23.0% | 24.0% | 29.0% | 广告可触达人数 | 中 | 广告后台潜在触达，不等于 MAU |
| Instagram | 1130万 | 48.7% | 51.1% | 61.4% | 广告可触达人数 | 中 | 广告后台潜在触达，不等于 MAU |
| LinkedIn | 380万 | 16.4% | 17.2% | 20.7% | 注册会员数 | 中 | LinkedIn 广告工具/会员口径，不等于活跃用户 |

## 日本

| 平台 | 平台用户数 | 占总人口比例 | 占互联网用户比例 | 占社交用户比例 | 数据口径 | 置信度 | 备注 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| note | 7360万 | 59.6% | 67.5% | 75.9% | 月活用户数（MAU） | 高 | note 官方披露 |
| X | 7090万 | 57.5% | 65.0% | 73.1% | 广告可触达人数 | 中 | 广告后台潜在触达 |
| Instagram | 5750万 | 46.6% | 52.8% | 59.3% | 广告可触达人数 | 中 | 广告后台潜在触达 |
| LINE | 9700万 | 78.6% | 89.0% | 100.0% | 月活用户数（MAU） | 高 | 官方/广泛引用口径 |
| LinkedIn | 490万 | 4.0% | 4.5% | 5.1% | 注册会员数 | 中 | 会员口径，不等于活跃用户 |

## 韩国

| 平台 | 平台用户数 | 占总人口比例 | 占互联网用户比例 | 占社交用户比例 | 数据口径 | 置信度 | 备注 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| X | 1000万 | 19.4% | 19.8% | 20.4% | 广告可触达人数 | 中 | 广告后台潜在触达 |
| Instagram | 2360万 | 45.7% | 46.8% | 48.3% | 广告可触达人数 | 中 | 广告后台潜在触达 |
| LinkedIn | 460万 | 8.9% | 9.1% | 9.4% | 注册会员数 | 中 | 会员口径 |
| Naver Blog | 暂无稳健国家级公开用户数 | — | — | — | 暂无可靠公开数据 | 低 | 可确认重要，但难拿到可比国家级用户数 |
| Brunch Story | 暂无稳健国家级公开用户数 | — | — | — | 暂无可靠公开数据 | 低 | 可确认重要，但难拿到可比国家级用户数 |

## 美国

| 平台 | 平台用户数 | 占总人口比例 | 占互联网用户比例 | 占社交用户比例 | 数据口径 | 置信度 | 备注 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| X | 1.04亿 | 30.1% | 32.3% | 41.1% | 广告可触达人数 | 中 | 广告后台潜在触达 |
| Instagram | 1.72亿 | 49.7% | 53.4% | 68.0% | 广告可触达人数 | 中 | 广告后台潜在触达 |
| LinkedIn | 2.50亿 | 72.3% | 77.6% | 98.8% | 注册会员数 | 中 | 会员口径，明显不等于 MAU |
| Substack | 暂无稳健国家级公开用户数 | — | — | — | 暂无可靠公开数据 | 低 | 官方更多给全球/创作者数据，缺国家级一致口径 |
| Medium | 暂无稳健国家级公开用户数 | — | — | — | 暂无可靠公开数据 | 低 | 缺国家级统一公开口径 |
| Reddit | 暂无稳健国家级公开用户数 | — | — | — | 暂无可靠公开数据 | 低 | 美国重要，但缺统一国家级公开月活口径 |

## 英国

| 平台 | 平台用户数 | 占总人口比例 | 占互联网用户比例 | 占社交用户比例 | 数据口径 | 置信度 | 备注 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| X | 2290万 | 33.0% | 33.8% | 41.8% | 广告可触达人数 | 中 | 广告后台潜在触达 |
| Instagram | 3340万 | 48.1% | 49.3% | 60.9% | 广告可触达人数 | 中 | 广告后台潜在触达 |
| LinkedIn | 4500万 | 64.8% | 66.4% | 82.1% | 注册会员数 | 中 | 会员口径 |

## 加拿大

| 平台 | 平台用户数 | 占总人口比例 | 占互联网用户比例 | 占社交用户比例 | 数据口径 | 置信度 | 备注 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| X | 1070万 | 26.8% | 28.2% | 33.8% | 广告可触达人数 | 中 | 广告后台潜在触达 |
| Instagram | 1980万 | 49.5% | 52.1% | 62.5% | 广告可触达人数 | 中 | 广告后台潜在触达 |
| LinkedIn | 2700万 | 67.5% | 71.1% | 85.2% | 注册会员数 | 中 | 会员口径 |

## 澳大利亚

| 平台 | 平台用户数 | 占总人口比例 | 占互联网用户比例 | 占社交用户比例 | 数据口径 | 置信度 | 备注 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| X | 520万 | 19.5% | 19.9% | 25.1% | 广告可触达人数 | 中 | 广告后台潜在触达 |
| Instagram | 1430万 | 53.2% | 54.8% | 68.4% | 广告可触达人数 | 中 | 广告后台潜在触达 |
| LinkedIn | 1700万 | 63.2% | 65.1% | 81.3% | 注册会员数 | 中 | 会员口径 |

## 德国

| 平台 | 平台用户数 | 占总人口比例 | 占互联网用户比例 | 占社交用户比例 | 数据口径 | 置信度 | 备注 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| X | 2160万 | 25.6% | 27.4% | 33.0% | 广告可触达人数 | 中 | 广告后台潜在触达 |
| Instagram | 3130万 | 37.1% | 39.7% | 47.8% | 广告可触达人数 | 中 | 广告后台潜在触达 |
| LinkedIn | 2100万 | 24.9% | 26.6% | 32.1% | 注册会员数 | 中 | 会员口径 |

## 法国

| 平台 | 平台用户数 | 占总人口比例 | 占互联网用户比例 | 占社交用户比例 | 数据口径 | 置信度 | 备注 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| X | 1550万 | 23.3% | 24.4% | 30.8% | 广告可触达人数 | 中 | 广告后台潜在触达 |
| Instagram | 2660万 | 39.9% | 41.9% | 52.8% | 广告可触达人数 | 中 | 广告后台潜在触达 |
| LinkedIn | 3400万 | 51.1% | 53.6% | 67.5% | 注册会员数 | 中 | 会员口径 |

## 印度

| 平台 | 平台用户数 | 占总人口比例 | 占互联网用户比例 | 占社交用户比例 | 数据口径 | 置信度 | 备注 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| X | 2410万 | 1.7% | 3.0% | 4.9% | 广告可触达人数 | 中 | 广告后台潜在触达 |
| Instagram | 4.14亿 | 28.4% | 51.4% | 84.3% | 广告可触达人数 | 中 | 广告后台潜在触达 |
| LinkedIn | 1.50亿 | 10.3% | 18.6% | 30.5% | 注册会员数 | 中 | 会员口径 |

## 印尼

| 平台 | 平台用户数 | 占总人口比例 | 占互联网用户比例 | 占社交用户比例 | 数据口径 | 置信度 | 备注 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| X | 2520万 | 8.8% | 11.9% | 17.6% | 广告可触达人数 | 中 | 广告后台潜在触达 |
| Instagram | 1.03亿 | 36.2% | 48.6% | 72.0% | 广告可触达人数 | 中 | 广告后台潜在触达 |
| LinkedIn | 3300万 | 11.6% | 15.6% | 23.1% | 注册会员数 | 中 | 会员口径 |

## 巴西

| 平台 | 平台用户数 | 占总人口比例 | 占互联网用户比例 | 占社交用户比例 | 数据口径 | 置信度 | 备注 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| X | 1600万 | 7.5% | 8.7% | 11.1% | 广告可触达人数 | 中 | 广告后台潜在触达 |
| Instagram | 1.41亿 | 66.4% | 77.0% | 97.9% | 广告可触达人数 | 中 | 广告后台潜在触达 |
| LinkedIn | 8100万 | 38.1% | 44.3% | 56.2% | 注册会员数 | 中 | 会员口径 |

## 墨西哥

| 平台 | 平台用户数 | 占总人口比例 | 占互联网用户比例 | 占社交用户比例 | 数据口径 | 置信度 | 备注 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| X | 1690万 | 12.9% | 15.4% | 18.2% | 广告可触达人数 | 中 | 广告后台潜在触达 |
| Instagram | 4880万 | 37.1% | 44.4% | 52.5% | 广告可触达人数 | 中 | 广告后台潜在触达 |
| LinkedIn | 2600万 | 19.8% | 23.6% | 28.0% | 注册会员数 | 中 | 会员口径 |

## 沙特

| 平台 | 平台用户数 | 占总人口比例 | 占互联网用户比例 | 占社交用户比例 | 数据口径 | 置信度 | 备注 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| X | 1570万 | 45.9% | 46.3% | 46.0% | 广告可触达人数 | 中 | 广告后台潜在触达 |
| Instagram | 1690万 | 49.4% | 49.9% | 49.6% | 广告可触达人数 | 中 | 广告后台潜在触达 |
| LinkedIn | 1100万 | 32.2% | 32.4% | 32.3% | 注册会员数 | 中 | 会员口径 |

## 阿联酋

| 平台 | 平台用户数 | 占总人口比例 | 占互联网用户比例 | 占社交用户比例 | 数据口径 | 置信度 | 备注 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| X | 300万 | 26.9% | 27.0% | 26.6% | 广告可触达人数 | 中 | 广告后台潜在触达 |
| Instagram | 760万 | 67.9% | 68.5% | 67.3% | 广告可触达人数 | 中 | 广告后台潜在触达 |
| LinkedIn | 940万 | 83.9% | 84.7% | 83.2% | 注册会员数 | 中 | 会员口径 |

这些“各国基础盘”和多数国家的 Instagram/X/LinkedIn 数值主要来自各国 Digital 2025 报告中的广告受众或会员口径；note 的日本 MAU 来自官方披露；Substack、Medium、Reddit、WhatsApp / Telegram，以及 Naver Blog、Brunch Story 在大多数国家缺少稳定、统一、可比的国家级公开用户数，所以这版没有硬填。([datareportal.com](https://datareportal.com/reports/digital-2025-japan))

下一条我可以继续专门给你补一版：**“哪些平台的数据口径最容易误读”**。

# 市场调研：重点市场对比表：Chrome + Edge 一起看

说明一下：

- **总人口** = 互联网用户 ÷ 互联网渗透率，按 DataReportal 数据反推
- **Chrome / Edge 理论用户池** = 互联网人口 × 浏览器份额
- 单位我统一写成 **百万（m）**，中国和印度这种大市场我也保留百万，方便横向对比
- “策略判断”是我基于份额、用户池和插件可安装路径给你的产品判断

| 市场 | 总人口(约) | 互联网人口 | 移动连接数 | Chrome份额 | Edge份额 | Chrome理论用户池 | Edge理论用户池 | 策略判断 | 数据来源 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 美国 | 348.0m | 324.0m | 417.0m | 51.67% | 8.16% | 167.4m | 26.4m | Chrome 主盘，Edge 必做 |  |
| 加拿大 | 40.2m | 38.2m | 42.4m | 47.11% | 8.64% | 18.0m | 3.3m | Chrome 主盘，Edge 有价值 |  |
| 英国 | 69.6m | 68.1m | 99.3m | 49.69% | 11.63% | 33.8m | 7.9m | 双渠道都要认真做 |  |
| 德国 | 84.0m | 78.5m | 110.0m | 52.41% | 8.71% | 41.1m | 6.8m | Chrome 主盘，Edge 不小 |  |
| 日本 | 123.0m | 107.0m | 193.0m | 55.68% | 12.86% | 59.6m | 13.8m | **最典型的双渠道重点市场** |  |
| 韩国 | 51.7m | 50.6m | 60.9m | 54.98% | 8.44% | 27.8m | 4.3m | Chrome 主盘，Edge 也应支持 |  |
| 台湾 | 23.1m | 22.3m | 29.4m | 61.83% | 4.73% | 13.8m | 1.1m | Chrome-first，Edge 作为办公补充 |  |
| 印度 | 1471.4m | 1030.0m | 1060.0m | 91.33% | 1.21% | 940.7m | 12.5m | **绝对 Chrome-first** |  |
| 印尼 | 285.7m | 230.0m | 331.0m | 81.98% | 4.42% | 188.6m | 10.2m | Chrome-first，大盘可观 |  |
| 菲律宾 | 117.0m | 98.0m | 137.0m | 85.84% | 4.61% | 84.1m | 4.5m | Chrome-first，Edge 次要 |  |
| 马来西亚 | 36.1m | 35.4m | 44.0m | 76.50% | 3.70% | 27.1m | 1.3m | Chrome-first，适合轻插件 |  |
| 中国大陆 | 1419.2m | 1300.0m | 1830.0m | 56.61% | 14.06% | 735.9m | 182.8m | **Edge 优先；Chrome 官方商店受限** |  |

---

## 这张表最该怎么理解

### 1）真正的 Chrome-first 市场

最典型的是 **印度、印尼、菲律宾、马来西亚**。

这些国家的共同点是：Chrome 份额非常高，Chrome 理论用户池巨大，而 Edge 份额明显小得多。对插件项目来说，这意味着：

- 首发可以优先冲 Chrome Web Store
- 产品设计更适合“轻量、快速安装、低教育成本”
- 落地页和商店素材更适合强调“即装即用”
    
    这些市场里，Edge 仍然值得兼容，但不应该吃掉你太多首发资源。
    

### 2）真正的双渠道重点市场

**日本、美国、英国、德国** 最值得你把 Chrome 和 Edge 放到同等优先级来设计。

原因不是 Edge 比 Chrome 大，而是这些国家的 Edge 已经大到足以影响你的渠道策略，尤其在桌面办公场景里更明显。日本最突出：全平台 Edge 约 12.86%，但桌面端已到 24.06%；美国桌面端 Edge 也有 14.67%。如果你的插件服务的是写作、整理、研究、知识工作，这些用户大量就在 Windows + Edge 的办公环境里。

### 3）中国大陆必须单独看

中国大陆在 Web 口径下，Chrome 和 Edge 的份额都不低，甚至 Edge 全平台 14%+、桌面端 22%+，说明 Windows 办公用户相当多。

但你的项目不是只关心“有没有人在用浏览器”，而是关心“能不能从官方商店顺滑装插件”。Chrome 这边，Google 官方写得很清楚：通常 Chrome 用户是直接从 Chrome Web Store 安装扩展；而 Google 透明度报告又持续跟踪各国对 Google 产品的流量中断。微软这边则有明确的 Edge Add-ons 官方分发站点，而且 Edge 支持从其他兼容商店安装扩展。落到策略上，中国大陆更像：

- **Edge Add-ons = 正常官方路径**
- **Chrome Web Store = 不能当自然安装主路径来指望**
    
    所以中国大陆不是“Chrome 最大市场之一”，而是“**浏览器份额大，但 Chrome 官方分发受限；Edge 更现实**”的特殊市场。
    

---

## 从插件分发角度，Chrome 和 Edge 应该怎么分工

更实用一点说，你现在应该把国家分成三组。

**第一组：Chrome-first**

印度、印尼、菲律宾、马来西亚。

这些市场里，Chrome 是绝对主盘，Edge 是补充。最适合你先冲 Chrome Web Store 排名、评价、自然流量。

**第二组：Chrome + Edge 双投**

美国、英国、德国、日本、韩国。

这类市场里，Chrome 依然更大，但 Edge 已经大到值得你单独写商店页、单独做截图、单独优化 listing。尤其日本，Edge 的桌面价值特别高。

**第三组：Edge 优先的特殊市场**

中国大陆。

如果你真的要做大陆用户，不应该把增长方案押在 Chrome Web Store SEO 上，而应该优先考虑：

- Edge Add-ons
- 官网下载页 / 文档页
- 企业内分发或侧载说明
- 后续桌面端 / Web 产品承接
    
    因为 Chrome 浏览器存在，不等于 Chrome 官方商店路径可依赖。
    

---

## 你现在最该盯的不是“份额”，而是这四个指标

如果你继续做市场筛选，我建议以后统一盯下面四个数：

**1. Chrome 理论用户池**

决定你用 Chrome Web Store 能吃到多大的自然盘。

**2. Edge 理论用户池**

决定你要不要把 Edge 当独立主渠道。

**3. 桌面端 Edge 强度**

这个对生产力插件特别重要。Edge 的全平台份额有时看起来不高，但桌面端会明显放大。全球桌面端 Edge 已接近 11%，日本桌面端更到 24% 左右。

**4. 官方商店可达性**

这是中国大陆和其他市场拉开差距的关键。

Chrome 这边，直接安装通常依赖 Chrome Web Store；Edge 这边，官方分发站点更独立，且还支持从其他兼容商店安装扩展。

# 第一步：市场 × 核心平台画像表

## 标记说明

- **主** = 重点平台，建议优先接入
- **辅** = 有价值，但不是第一优先级
- **引** = 更偏引流/传播入口，不适合机械照搬全文
- **弱** = 可存在，但当前阶段优先级低
- **无** = 基本不考虑

括号里的角色说明：

- **母稿** = 适合放完整正文
- **专栏** = 适合系列化、持续沉淀
- **专业** = 偏职业、B2B、行业表达
- **社交** = 偏人格化、互动、轻表达
- **入口** = 偏引流、传播、摘要
- **搜索** = 偏搜索发现
- **订阅** = 偏 newsletter / subscriber 模式

## 第一版重点市场 × 核心平台画像表

| 国家/地区 | 微信公众号 | 知乎 | 小红书 | 头条号 | note | X | Instagram | LINE | Naver Blog | Brunch Story | LinkedIn | Substack | Medium | Reddit | WhatsApp/Telegram |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| **中国大陆** | 主（母稿/转化） | 主（知识/专栏） | 主（社交/经验） | 主（信息流/分发） | 无 | 弱 | 辅（形象/社交） | 无 | 无 | 无 | 弱 | 弱 | 弱 | 无 | 弱 |
| **中国台湾** | 无 | 弱 | 弱 | 无 | 无 | 辅（观点/入口） | 辅（社交/形象） | 弱 | 无 | 无 | 辅（专业） | 弱 | 弱 | 弱 | 辅（传播） |
| **日本** | 无 | 无 | 弱 | 无 | 主（母稿/专栏） | 主（入口/观点） | 辅（人格/入口） | 主（入口/社交） | 无 | 无 | 辅（专业） | 辅（订阅） | 弱 | 弱 | 弱 |
| **韩国** | 无 | 无 | 弱 | 无 | 弱 | 辅（话题/社交） | 辅（人格/社交） | 弱 | 主（搜索/母稿） | 主（专栏/长文） | 辅（专业） | 弱 | 弱 | 弱 | 弱 |
| **美国** | 无 | 无 | 无 | 无 | 无 | 辅（观点/入口） | 辅（人格/社交） | 无 | 无 | 无 | 主（专业/品牌） | 主（订阅/母稿） | 主（开放长文） | 主（社区/讨论） | 辅（社群/传播） |
| **英国** | 无 | 无 | 无 | 无 | 无 | 辅（观点/入口） | 辅（人格/社交） | 无 | 无 | 无 | 主（专业/品牌） | 主（订阅/母稿） | 主（开放长文） | 辅（社区） | 辅（传播） |
| **加拿大** | 无 | 无 | 无 | 无 | 无 | 辅（观点/入口） | 辅（社交） | 无 | 无 | 无 | 主（专业） | 辅（订阅） | 辅（开放长文） | 辅（社区） | 辅（传播） |
| **澳大利亚** | 无 | 无 | 无 | 无 | 无 | 辅（观点/入口） | 辅（社交） | 无 | 无 | 无 | 主（专业） | 辅（订阅） | 辅（开放长文） | 辅（社区） | 辅（传播） |
| **德国** | 无 | 无 | 无 | 无 | 无 | 辅（观点） | 辅（形象/社交） | 无 | 无 | 无 | 主（专业/B2B） | 辅（订阅） | 辅（开放长文） | 弱 | 辅（传播） |
| **法国** | 无 | 无 | 无 | 无 | 无 | 辅（观点） | 辅（形象/社交） | 无 | 无 | 无 | 主（专业/观点） | 辅（订阅） | 辅（开放长文） | 弱 | 辅（传播） |
| **印度** | 无 | 无 | 弱 | 无 | 弱 | 辅（观点/传播） | 辅（社交/传播） | 无 | 无 | 无 | 主（专业/增长） | 辅（订阅） | 辅（开放长文） | 弱 | 主（传播入口） |
| **印尼** | 无 | 无 | 弱 | 无 | 弱 | 弱 | 辅（社交/传播） | 无 | 无 | 无 | 辅（专业） | 辅（订阅） | 辅（开放长文） | 弱 | 主（传播入口） |
| **巴西** | 无 | 无 | 无 | 无 | 无 | 辅（社交/观点） | 主（人格/社交） | 无 | 无 | 无 | 辅（专业） | 辅（订阅） | 辅（开放长文） | 弱 | 主（传播入口） |
| **墨西哥** | 无 | 无 | 无 | 无 | 无 | 辅（社交/观点） | 辅（社交） | 无 | 无 | 无 | 辅（专业） | 辅（订阅） | 辅（开放长文） | 弱 | 主（传播入口） |
| **沙特** | 无 | 无 | 无 | 无 | 无 | 主（观点/传播） | 辅（形象/社交） | 无 | 无 | 无 | 主（专业/B2B） | 辅（订阅） | 辅（开放长文） | 弱 | 主（传播入口） |
| **阿联酋** | 无 | 无 | 无 | 无 | 无 | 主（观点/传播） | 辅（形象/社交） | 无 | 无 | 无 | 主（专业/B2B） | 辅（订阅） | 辅（开放长文） | 弱 | 主（传播入口） |

# 这张表怎么用

你后面做产品时，不要把所有“主”和“辅”都一起做。

更好的做法是先把每个市场拆成三类：

## 1. 母稿平台

适合放完整文章、长文、系列内容

- 中国大陆：公众号、知乎
- 日本：note
- 韩国：Naver Blog、Brunch Story
- 美国/英国：Substack、Medium
- 德国/法国：LinkedIn、Medium/Substack
- 印度：LinkedIn
- 巴西/墨西哥：严格说母稿平台没那么强，更多靠辅平台承接

## 2. 入口平台

适合发摘要、钩子、引流、传播

- 日本：X、LINE、Instagram
- 中国大陆：小红书、头条号
- 美国/英国：X、Reddit
- 印度/印尼：WhatsApp、Instagram、X
- 巴西/墨西哥：Instagram、WhatsApp、X
- 沙特/阿联酋：X、WhatsApp/Telegram、Instagram

## 3. 专业平台

适合职业表达、B2B、行业内容

- 美国/英国：LinkedIn
- 德国/法国：LinkedIn
- 印度：LinkedIn
- 沙特/阿联酋：LinkedIn

# 第二步：平台 × 任务适配表

## 一、先固定主任务和属性维度

### 1）主任务

| 任务 | 含义 |
| --- | --- |
| **Full Article** | 完整文章发布，承载正文 |
| **Summary** | 母稿压缩版，适合摘要、导语、简介 |
| **Teaser** | 引流版，核心目的是让人点进去继续看 |
| **Opinion** | 观点表达版，强调立场、判断、评论 |
| **Social Post** | 社交传播版，强调互动、轻表达、可转发 |
| **Conversion** | 转化版，强调订阅、关注、留资、购买、报名 |

### 2）属性维度

| 属性维度 | 含义 | 取值 |
| --- | --- | --- |
| Length | 输出长度 | short / medium / long |
| Goal | 直接目标 | read / click / follow / subscribe / discuss / convert |
| Tone | 语气风格 | neutral / warm / professional / energetic / reflective |
| Density | 信息密度 | low / medium / high |
| CTA Strength | 引导强度 | none / soft / medium / strong |
| Structure Form | 结构形式 | article / post / thread / caption / abstract / note |

## 二、A 表：平台 × 任务强度矩阵

标记说明：

- **高** = 很适合，应该重点支持
- **中** = 可以支持，但不是这个平台最强用法
- **低** = 勉强可做，不建议当主打法
- **弱** = 不建议重点做

### 核心平台适配矩阵

| 平台 | Full Article | Summary | Teaser | Opinion | Social Post | Conversion |
| --- | --- | --- | --- | --- | --- | --- |
| **微信公众号** | 高 | 中 | 低 | 中 | 低 | 高 |
| **知乎** | 高 | 中 | 低 | 高 | 低 | 中 |
| **小红书** | 低 | 中 | 高 | 中 | 高 | 中 |
| **头条号** | 中 | 高 | 中 | 中 | 中 | 中 |
| **note** | 高 | 中 | 中 | 中 | 低 | 中 |
| **X** | 低 | 高 | 高 | 高 | 中 | 中 |
| **Instagram** | 低 | 中 | 高 | 低 | 高 | 中 |
| **LINE** | 弱 | 中 | 高 | 低 | 中 | 中 |
| **Naver Blog** | 高 | 中 | 低 | 中 | 低 | 中 |
| **Brunch Story** | 高 | 中 | 低 | 中 | 低 | 低 |
| **LinkedIn** | 中 | 高 | 中 | 高 | 中 | 高 |
| **Substack** | 高 | 中 | 低 | 中 | 低 | 高 |
| **Medium** | 高 | 中 | 低 | 中 | 低 | 低 |
| **Reddit** | 低 | 中 | 中 | 高 | 高 | 弱 |
| **WhatsApp / Telegram** | 弱 | 中 | 高 | 低 | 高 | 中 |

## B 表：平台 × 任务默认属性维度表

这张表才是关键。

它定义的是：

**某个任务在某个平台上，默认应该是什么参数。**

---

### 1）微信公众号

| 平台 | 任务 | Length | Goal | Tone | Density | CTA | Structure |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 微信公众号 | Full Article | long | read | neutral | medium | medium | article |
| 微信公众号 | Summary | medium | read | neutral | medium | soft | abstract |
| 微信公众号 | Teaser | short | click | neutral | low | medium | note |
| 微信公众号 | Opinion | medium/long | discuss | neutral | high | soft | article |
| 微信公众号 | Social Post | short | follow | warm | low | soft | note |
| 微信公众号 | Conversion | medium/long | convert | neutral | medium | strong | article |

---

### 2）知乎

| 平台 | 任务 | Length | Goal | Tone | Density | CTA | Structure |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 知乎 | Full Article | long | read | professional | high | soft | article |
| 知乎 | Summary | medium | read | professional | medium | none/soft | abstract |
| 知乎 | Teaser | short | click | neutral | low | soft | post |
| 知乎 | Opinion | medium/long | discuss | professional | high | soft | article |
| 知乎 | Social Post | short | discuss | neutral | low | none | post |
| 知乎 | Conversion | medium | follow/convert | professional | medium | medium | article |

---

### 3）小红书

| 平台 | 任务 | Length | Goal | Tone | Density | CTA | Structure |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 小红书 | Full Article | medium | read | warm | medium | soft | caption |
| 小红书 | Summary | short/medium | click | warm | low | soft | caption |
| 小红书 | Teaser | short | click | energetic | low | medium | caption |
| 小红书 | Opinion | medium | discuss | warm | medium | soft | caption |
| 小红书 | Social Post | medium | follow | energetic | medium | medium | caption |
| 小红书 | Conversion | medium | convert | energetic | medium | medium | caption |

---

### 4）头条号

| 平台 | 任务 | Length | Goal | Tone | Density | CTA | Structure |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 头条号 | Full Article | medium | read | neutral | high | soft | article |
| 头条号 | Summary | medium | read/click | neutral | high | soft | abstract |
| 头条号 | Teaser | short | click | energetic | medium | medium | post |
| 头条号 | Opinion | medium | discuss | neutral | high | soft | article |
| 头条号 | Social Post | short/medium | follow | energetic | medium | soft | post |
| 头条号 | Conversion | medium | convert | neutral | medium | medium | article |

---

### 5）note

| 平台 | 任务 | Length | Goal | Tone | Density | CTA | Structure |
| --- | --- | --- | --- | --- | --- | --- | --- |
| note | Full Article | long | read | reflective | medium | soft | article |
| note | Summary | medium | read | warm | medium | none/soft | note |
| note | Teaser | short/medium | click | warm | low | soft | note |
| note | Opinion | medium/long | discuss | reflective | medium/high | soft | article |
| note | Social Post | short | follow | warm | low | none | note |
| note | Conversion | medium | subscribe/convert | warm | medium | medium | article |

---

### 6）X

| 平台 | 任务 | Length | Goal | Tone | Density | CTA | Structure |
| --- | --- | --- | --- | --- | --- | --- | --- |
| X | Full Article | short | read | neutral | low | none | post |
| X | Summary | short | click/read | neutral | medium | soft | post |
| X | Teaser | short | click | neutral | low | soft | post |
| X | Opinion | short/medium | discuss | professional | medium | none/soft | thread |
| X | Social Post | short | follow | energetic | low | soft | post |
| X | Conversion | short | convert | professional | low | medium | post |

---

### 7）Instagram

| 平台 | 任务 | Length | Goal | Tone | Density | CTA | Structure |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Instagram | Full Article | short/medium | read | warm | low | none | caption |
| Instagram | Summary | short | click | warm | low | soft | caption |
| Instagram | Teaser | short | click | warm | low | soft | caption |
| Instagram | Opinion | short | discuss | warm | low/medium | soft | caption |
| Instagram | Social Post | medium | follow | energetic | low | medium | caption |
| Instagram | Conversion | medium | convert | energetic | low/medium | medium | caption |

---

### 8）LINE

| 平台 | 任务 | Length | Goal | Tone | Density | CTA | Structure |
| --- | --- | --- | --- | --- | --- | --- | --- |
| LINE | Full Article | short | read | neutral | low | none | post |
| LINE | Summary | short | click/read | warm | low | soft | post |
| LINE | Teaser | short | click | warm | low | soft | post |
| LINE | Opinion | short | discuss | neutral | low | none | post |
| LINE | Social Post | short | follow | warm | low | soft | post |
| LINE | Conversion | short | convert | warm | low | medium | post |

---

### 9）Naver Blog

| 平台 | 任务 | Length | Goal | Tone | Density | CTA | Structure |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Naver Blog | Full Article | long | read | neutral | medium | soft | article |
| Naver Blog | Summary | medium | read | neutral | medium | none/soft | abstract |
| Naver Blog | Teaser | short | click | neutral | low | soft | post |
| Naver Blog | Opinion | medium | discuss | professional | medium/high | soft | article |
| Naver Blog | Social Post | short | follow | warm | low | soft | post |
| Naver Blog | Conversion | medium | convert | neutral | medium | medium | article |

---

### 10）Brunch Story

| 平台 | 任务 | Length | Goal | Tone | Density | CTA | Structure |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Brunch Story | Full Article | long | read | reflective | medium | none/soft | article |
| Brunch Story | Summary | medium | read | reflective | medium | none | note |
| Brunch Story | Teaser | short | click | warm | low | soft | note |
| Brunch Story | Opinion | medium/long | discuss | reflective | medium/high | soft | article |
| Brunch Story | Social Post | short | follow | warm | low | none | note |
| Brunch Story | Conversion | medium | convert | professional | medium | soft | article |

---

### 11）LinkedIn

| 平台 | 任务 | Length | Goal | Tone | Density | CTA | Structure |
| --- | --- | --- | --- | --- | --- | --- | --- |
| LinkedIn | Full Article | medium/long | read | professional | medium | soft | article |
| LinkedIn | Summary | medium | click/read | professional | medium | soft | post |
| LinkedIn | Teaser | short/medium | click | professional | low/medium | soft | post |
| LinkedIn | Opinion | medium | discuss | professional | medium | soft | post |
| LinkedIn | Social Post | short/medium | follow | professional | low | soft | post |
| LinkedIn | Conversion | medium | convert | professional | medium | medium | post/article |

---

### 12）Substack

| 平台 | 任务 | Length | Goal | Tone | Density | CTA | Structure |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Substack | Full Article | long | subscribe/read | reflective | medium | medium | article |
| Substack | Summary | medium | read | reflective | medium | soft | abstract |
| Substack | Teaser | short | subscribe/click | warm | low | medium | note |
| Substack | Opinion | medium/long | discuss/read | reflective | medium/high | soft | article |
| Substack | Social Post | short | follow | warm | low | none | note |
| Substack | Conversion | medium | subscribe/convert | professional | medium | strong | article |

---

### 13）Medium

| 平台 | 任务 | Length | Goal | Tone | Density | CTA | Structure |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Medium | Full Article | long | read | neutral | medium | none/soft | article |
| Medium | Summary | medium | read | neutral | medium | none | abstract |
| Medium | Teaser | short | click | neutral | low | soft | note |
| Medium | Opinion | medium/long | discuss/read | professional | medium/high | soft | article |
| Medium | Social Post | short | follow | neutral | low | none | note |
| Medium | Conversion | medium | convert | professional | medium | soft | article |

---

### 14）Reddit

| 平台 | 任务 | Length | Goal | Tone | Density | CTA | Structure |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Reddit | Full Article | medium | read | neutral | medium | none | post |
| Reddit | Summary | medium | discuss/read | neutral | medium | none | post |
| Reddit | Teaser | short | click | neutral | low | none/soft | post |
| Reddit | Opinion | medium | discuss | professional/neutral | medium/high | none | post |
| Reddit | Social Post | medium | discuss/follow | energetic | low/medium | none | post |
| Reddit | Conversion | short | convert | professional | low | weak | post |

---

### 15）WhatsApp / Telegram

| 平台 | 任务 | Length | Goal | Tone | Density | CTA | Structure |
| --- | --- | --- | --- | --- | --- | --- | --- |
| WhatsApp / Telegram | Full Article | short | read | neutral | low | none | post |
| WhatsApp / Telegram | Summary | short | click/read | warm | low | soft | post |
| WhatsApp / Telegram | Teaser | short | click | warm | low | soft | post |
| WhatsApp / Telegram | Opinion | short | discuss | neutral | low/medium | none | post |
| WhatsApp / Telegram | Social Post | short | follow/share | warm | low | soft | post |
| WhatsApp / Telegram | Conversion | short | convert | warm | low | medium | post |

---

# 四、怎么用这张表

这张表不是最终策略。

它是**平台默认值底图**。

也就是说，第三步你应该这么做：

## 第三步 = 市场修正

例如：

### 日本 × X × Teaser

先取第二步默认值：

- short
- click
- neutral
- low
- soft
- post

然后日本市场修正成：

- short
- click
- **warm**
- low
- soft
- post

这里只改 tone。

---

### 德国 × LinkedIn × Opinion

先取第二步默认值：

- medium
- discuss
- professional
- medium
- soft
- post

然后德国修正成：

- medium
- discuss
- professional
- **high**
- **none/soft**
- post

改的是 density 和 CTA。

---

### 中国 × 小红书 × Social Post

先取第二步默认值：

- medium
- follow
- energetic
- medium
- medium
- caption

中国市场可能基本不需要改，

或者只微调：

- goal: follow → follow/click

---

# 第三步：**市场修正式三维策略单元表**

**第三步的核心不是重新定义内容模板，而是在第二步“平台 × 任务默认适配表”的基础上，结合不同市场的文化语境、表达习惯与平台使用方式，对默认参数进行局部修正。系统先继承平台默认值，再叠加市场修正项，最终得到可直接用于生成和发布的最终生效值。**

第三步不是重新从零定义一套策略。
它的正确作用是：

**在第二步“平台默认值底图”的基础上，结合不同国家/地区的文化语境、阅读习惯和平台使用方式，对默认值做局部修正，得到最终可发布的策略单元。**

所以，第三步本质上不是“另起炉灶”，而是：

**默认值 → 修正 → 最终生效值**

---

# **一、先回顾第二步到底产出了什么**

第二步你已经有两张表：

## **1）平台 × 任务强度矩阵**

它回答的是：

**某个平台适不适合承载某个主任务。**

例如：

- X 很适合 Teaser 和 Opinion
- note 很适合 Full Article
- LinkedIn 很适合 Opinion 和 Conversion
- 小红书很适合 Social Post

这张表的作用是：
**先筛选任务是否值得在该平台上做。**

也就是说，如果某个平台对某个任务是“低”或“弱”，那第三步通常就不需要重点展开。

---

## **2）平台 × 任务默认属性维度表**

它回答的是：

**如果这个任务适合在这个平台上做，那么在不考虑国家/地区时，它默认应该长成什么样。**

例如：

### **X × Teaser 的默认值**

- Length = short
- Goal = click
- Tone = neutral
- Density = low
- CTA = soft
- Structure = post

### **note × Full Article 的默认值**

- Length = long
- Goal = read
- Tone = reflective
- Density = medium
- CTA = soft
- Structure = article

### **LinkedIn × Opinion 的默认值**

- Length = medium
- Goal = discuss
- Tone = professional
- Density = medium
- CTA = soft
- Structure = post

这张表的作用是：
**定义平台基线模板。**

---

# **二、所以第三步到底在做什么**

第三步要做的，不是再重新判断“这个平台适不适合这个任务”。
这个问题第二步已经回答过了。

第三步只做一件事：

## **在第二步平台默认值的基础上，做市场修正**

也就是：

### **第一步**

先确定这个平台在该市场里是不是重要平台

### **第二步**

再确定这个任务在这个平台上的默认模板

### **第三步**

最后判断：

**在这个具体市场里，这个平台默认模板需要改哪些地方，才能更贴合当地用户。**

所以第三步的本质是：

- *Final Strategy
= Platform Default Template
- Market Override**

中文就是：

**最终策略 = 平台默认值 + 市场修正项**

---

# **三、什么叫“从默认值到修正”的过程**

你可以把它理解成一个三段式流程：

## **第 1 段：先取默认值**

从第二步里，取出一个“平台 × 任务”的默认模板。

例如：

### **X × Teaser**

默认值：

- short
- click
- neutral
- low
- soft
- post

---

## **第 2 段：看这个模板在某个市场里哪里不贴合**

例如放到日本市场时，你会发现：

- 日本用户更吃自然、柔和、不像硬广的表达
- 所以 tone 不应该只是 neutral，更适合 warm
- 其他参数大体没问题

于是你得到修正项：

- tone: neutral → warm

---

## **第 3 段：生成最终生效值**

把默认值和修正项合并：

### **日本 × X × Teaser 最终生效值**

- short
- click
- warm
- low
- soft
- post

这就是第三步真正的产物。

---

# **四、第三步的标准输出格式**

以后你每一个三维策略单元，都建议统一写成下面这个格式。

---

## **市场 × 平台 × 任务**

### **1. 平台默认值**

从第二步直接取值

### **2. 市场修正项**

只写需要改动的字段，并说明为什么改

### **3. 最终生效值**

把默认值和修正项合并后的结果

### **4. 说明**

补充解释：

- 适合什么场景
- 不适合什么场景
- 核心注意点是什么

---

# **五、第三步完整示例表**

下面我按这个格式，正式输出第三步的首批重点策略单元。

---

## **1）中国大陆 × 微信公众号 × Full Article**

### **1. 平台默认值**

来自第二步“微信公众号 × Full Article”：

- Length = long
- Goal = read
- Tone = neutral
- Density = medium
- CTA = medium
- Structure = article

### **2. 市场修正项**

中国大陆公众号环境下，完整文章通常更强调逻辑清晰、信息完整和正式感，因此做如下修正：

- Tone：neutral → **professional / neutral**
- Density：medium → **medium / high**

### **3. 最终生效值**

- Length = long
- Goal = read
- Tone = professional / neutral
- Density = medium / high
- CTA = medium
- Structure = article

### **4. 说明**

这是典型的“正式长文发布”单元。
适合知识内容、行业分析、品牌文章、深度观点。
不适合做短促引流。

---

## **2）中国大陆 × 知乎 × Opinion**

### **1. 平台默认值**

来自第二步“知乎 × Opinion”：

- Length = medium / long
- Goal = discuss
- Tone = professional
- Density = high
- CTA = soft
- Structure = article

### **2. 市场修正项**

中国大陆知乎场景中，观点表达往往兼顾讨论和阅读沉淀，因此修正为：

- Goal：discuss → **discuss / read**
- CTA：soft → **none / soft**

### **3. 最终生效值**

- Length = medium / long
- Goal = discuss / read
- Tone = professional
- Density = high
- CTA = none / soft
- Structure = article

### **4. 说明**

适合观点长文、解释型分析、专业论证。
不适合过强转化，也不适合纯社交碎片。

---

## **3）中国大陆 × 小红书 × Social Post**

### **1. 平台默认值**

来自第二步“小红书 × Social Post”：

- Length = medium
- Goal = follow
- Tone = energetic
- Density = medium
- CTA = medium
- Structure = caption

### **2. 市场修正项**

中国大陆小红书常常同时承担“关注”和“主页点击/后续阅读”的双目标，因此修正为：

- Goal：follow → **follow / click**

### **3. 最终生效值**

- Length = medium
- Goal = follow / click
- Tone = energetic
- Density = medium
- CTA = medium
- Structure = caption

### **4. 说明**

适合把母稿改成知识笔记、经验清单、图文摘要。
不适合机械贴全文。

---

## **4）中国大陆 × 头条号 × Summary**

### **1. 平台默认值**

来自第二步“头条号 × Summary”：

- Length = medium
- Goal = read / click
- Tone = neutral
- Density = high
- CTA = soft
- Structure = abstract

### **2. 市场修正项**

头条号的信息流环境更接受偏分发型的表达，因此修正为：

- Tone：neutral → **neutral / energetic**
- Structure：abstract → **abstract / article**

### **3. 最终生效值**

- Length = medium
- Goal = read / click
- Tone = neutral / energetic
- Density = high
- CTA = soft
- Structure = abstract / article

### **4. 说明**

适合信息流摘要版和压缩版正文。
不适合铺垫太长，也不适合过度抒情。

---

## **5）日本 × note × Full Article**

### **1. 平台默认值**

来自第二步“note × Full Article”：

- Length = long
- Goal = read
- Tone = reflective
- Density = medium
- CTA = soft
- Structure = article

### **2. 市场修正项**

note 本身就是日本平台，所以默认值已经很接近本地最优。
仅做轻微修正：

- Tone：reflective → **warm / reflective**

### **3. 最终生效值**

- Length = long
- Goal = read
- Tone = warm / reflective
- Density = medium
- CTA = soft
- Structure = article

### **4. 说明**

适合完整表达、专栏式写作、作者沉淀。
不适合过强营销和标题党。

---

## **6）日本 × X × Teaser**

### **1. 平台默认值**

来自第二步“X × Teaser”：

- Length = short
- Goal = click
- Tone = neutral
- Density = low
- CTA = soft
- Structure = post

### **2. 市场修正项**

日本 X 更适合自然分享，而不是硬广告式引流，因此修正为：

- Tone：neutral → **warm**

### **3. 最终生效值**

- Length = short
- Goal = click
- Tone = warm
- Density = low
- CTA = soft
- Structure = post

### **4. 说明**

适合为 note 母稿导流。
不适合机械复制长文摘要。

---

## **7）日本 × Instagram × Social Post**

### **1. 平台默认值**

来自第二步“Instagram × Social Post”：

- Length = medium
- Goal = follow
- Tone = energetic
- Density = low
- CTA = medium
- Structure = caption

### **2. 市场修正项**

日本 Instagram 更重氛围感和人格感，因此修正为：

- Tone：energetic → **warm**
- CTA：medium → **soft / medium**

### **3. 最终生效值**

- Length = medium
- Goal = follow
- Tone = warm
- Density = low
- CTA = soft / medium
- Structure = caption

### **4. 说明**

适合摘录卡片、视觉摘要、人格展示。
不适合过强推销感。

---

## **8）韩国 × Naver Blog × Full Article**

### **1. 平台默认值**

来自第二步“Naver Blog × Full Article”：

- Length = long
- Goal = read
- Tone = neutral
- Density = medium
- CTA = soft
- Structure = article

### **2. 市场修正项**

韩国 Naver Blog 更强调清晰、有组织和可发现性，因此修正为：

- Tone：neutral → **professional / neutral**
- Density：medium → **medium / high**

### **3. 最终生效值**

- Length = long
- Goal = read
- Tone = professional / neutral
- Density = medium / high
- CTA = soft
- Structure = article

### **4. 说明**

适合搜索友好型长文和实用信息组织。
不适合过度社交化表达。

---

## **9）韩国 × Brunch Story × Full Article**

### **1. 平台默认值**

来自第二步“Brunch Story × Full Article”：

- Length = long
- Goal = read
- Tone = reflective
- Density = medium
- CTA = none / soft
- Structure = article

### **2. 市场修正项**

韩国 Brunch 更偏作品感和专栏感，因此只做轻微修正：

- Tone：reflective → **reflective / warm**

### **3. 最终生效值**

- Length = long
- Goal = read
- Tone = reflective / warm
- Density = medium
- CTA = none / soft
- Structure = article

### **4. 说明**

适合作者型长文、专栏式表达。
不适合信息流风格和强转化。

---

## **10）美国 × LinkedIn × Opinion**

### **1. 平台默认值**

来自第二步“LinkedIn × Opinion”：

- Length = medium
- Goal = discuss
- Tone = professional
- Density = medium
- CTA = soft
- Structure = post

### **2. 市场修正项**

美国 LinkedIn 更接受更鲜明的个人品牌表达，因此修正为：

- Tone：professional → **professional / energetic**
- Structure：post → **post / thread-like post**

### **3. 最终生效值**

- Length = medium
- Goal = discuss
- Tone = professional / energetic
- Density = medium
- CTA = soft
- Structure = post / thread-like post

### **4. 说明**

适合 thought leadership、行业判断、创始人表达。
不适合照搬 newsletter 全文。

---

## **11）美国 × Substack × Full Article**

### **1. 平台默认值**

来自第二步“Substack × Full Article”：

- Length = long
- Goal = subscribe / read
- Tone = reflective
- Density = medium
- CTA = medium
- Structure = article

### **2. 市场修正项**

美国 Substack 很多内容既是文章也是订阅关系维护，因此修正为：

- Tone：reflective → **reflective / professional**

### **3. 最终生效值**

- Length = long
- Goal = subscribe / read
- Tone = reflective / professional
- Density = medium
- CTA = medium
- Structure = article

### **4. 说明**

适合 newsletter 正文、持续订阅写作。
不适合做纯社交流量帖。

---

## **12）德国 × LinkedIn × Opinion**

### **1. 平台默认值**

来自第二步“LinkedIn × Opinion”：

- Length = medium
- Goal = discuss
- Tone = professional
- Density = medium
- CTA = soft
- Structure = post

### **2. 市场修正项**

德国市场更强调可信度与信息完整性，因此修正为：

- Density：medium → **high**
- CTA：soft → **none / soft**

### **3. 最终生效值**

- Length = medium
- Goal = discuss
- Tone = professional
- Density = high
- CTA = none / soft
- Structure = post

### **4. 说明**

适合 B2B 观点表达、专业判断、行业评论。
不适合高情绪营销式表达。

---

# **六、第三步的本质总结**

第三步真正做的事情是：

## **1）先继承第二步平台默认值**

这是起点，不是从零开始。

## **2）只对必要字段做市场修正**

不是把所有字段都重写，而是只改那些在当地确实需要偏移的部分。

## **3）得到最终生效值**

这才是后面真正用来生成内容的参数。

所以第三步绝对不是：

**再造一张新表。**

而是：

**在第二步底图上，叠一层地区化修正规则。**

# **第四步：可执行生成规则表**

**系统首先识别目标市场和目标平台，确定该平台在当地所扮演的内容角色；随后基于“平台 × 任务”的默认模板生成一组基础参数；再根据不同地区的文化语境、阅读习惯和表达偏好，对这些参数进行局部修正；最后将修正后的最终生效值拆解为标题、开头、正文、结构、CTA 和输出格式等可执行规则，用于生成最终发布版本。**

到这一步，你已经有三层：

1. **市场 × 平台画像表**
2. **平台 × 任务默认适配表**
3. **市场修正式三维策略单元表**

第四步要做的，就是把第三步里的 **最终生效值**，翻译成插件或规则引擎真正可调用的规则。

也就是说：

**最终生效值**
不是只停留在：

- Length = medium
- Tone = warm
- CTA = soft

而要继续往下变成：

- 标题应该多长
- 开头应该怎么起
- 段落应该多短
- 要不要摘要
- CTA 放哪里
- 最后输出成哪种结构
- 

# **一、第四步的标准结构**

我建议每个策略单元都拆成下面这 8 类规则。

## **1）标题规则**

回答：

- 要不要标题
- 标题长度大概多少
- 标题更偏信息型、判断型、经验型，还是情绪型
- 是否允许强钩子
- 是否允许问句/数字/悬念

## **2）开头规则**

回答：

- 开头是先讲结论，还是先铺背景
- 第一段大概几句
- 是“观点开场”“故事开场”“摘要开场”还是“问题开场”

## **3）正文密度规则**

回答：

- 段落长短
- 小标题密度
- 是否要列表化
- 是否要压缩铺垫
- 是否优先结论前置

## **4）结构字段规则**

回答：

- 是否必须标题
- 是否需要封面
- 是否需要摘要
- 是否需要标签
- 是否需要配图
- 是否支持长文
- 是否需要链接

## **5）CTA 规则**

回答：

- 要不要 CTA
- CTA 放开头、中段还是结尾
- CTA 是关注、点击、订阅还是购买
- 语气强弱如何

## **6）输出格式规则**

回答：

- 输出 article / post / thread / caption / abstract
- 最长字数区间
- 是否拆帖
- 是否保留引用和列表

## **7）禁忌规则**

回答：

- 不要做什么
- 哪些表达风格会显得违和
- 哪些结构不要硬搬

## **8）成功指标规则**

回答：

- 发布后看什么指标
- 更看阅读、点击、互动还是转化

---

# **二、把第四步写成模板**

以后你每个单元都按这个模板走：

---

## **市场 × 平台 × 任务**

### **A. 最终生效值**

- Length =
- Goal =
- Tone =
- Density =
- CTA =
- Structure =

### **B. 标题规则**

- 标题是否必须：
- 标题长度：
- 标题风格：
- 禁止事项：

### **C. 开头规则**

- 开头类型：
- 首段长度：
- 是否结论前置：

### **D. 正文规则**

- 段落长度：
- 信息密度：
- 是否保留小标题：
- 是否优先列表化：

### **E. 结构字段规则**

- 封面：
- 摘要：
- 标签：
- 配图：
- 链接：
- 结构形式：

### **F. CTA 规则**

- CTA 强度：
- CTA 位置：
- CTA 类型：

### **G. 禁忌规则**

- 不要……
- 避免……

### **H. 成功指标**

- 重点看……

---

# **三、我先给你做 6 个示范单元**

---

## **1）中国大陆 × 微信公众号 × Full Article**

### **A. 最终生效值**

- Length = long
- Goal = read
- Tone = professional / neutral
- Density = medium / high
- CTA = medium
- Structure = article

### **B. 标题规则**

- 标题必须有
- 长度建议中等
- 风格偏信息型、判断型、主题明确型
- 不要过度标题党

### **C. 开头规则**

- 开头先交代背景和主题
- 首段 2–4 句
- 不一定强行结论前置，但要尽快进入主题

### **D. 正文规则**

- 段落中等长度
- 可使用二级小标题
- 允许列表、引用、图文混排
- 信息密度中高，不能太散

### **E. 结构字段规则**

- 封面：强建议
- 摘要：建议有
- 标签：可有可无
- 配图：建议适度使用
- 链接：可有，但不要喧宾夺主
- 结构形式：完整文章

### **F. CTA 规则**

- 强度中等
- 放结尾最自然
- 类型以关注、转发、后续阅读为主

### **G. 禁忌规则**

- 不要像朋友圈碎碎念
- 不要只做短摘要
- 不要强推销到破坏文章完整性

### **H. 成功指标**

- 阅读完成度
- 收藏
- 转发
- 关注转化

---

## **2）中国大陆 × 小红书 × Social Post**

### **A. 最终生效值**

- Length = medium
- Goal = follow / click
- Tone = energetic
- Density = medium
- CTA = medium
- Structure = caption

### **B. 标题规则**

- 标题必须有
- 长度偏短到中
- 风格偏结果导向、经验导向、钩子导向
- 可用数字、对比、经验口吻

### **C. 开头规则**

- 强烈建议结论前置
- 首段 1–2 句
- 第一屏就要让人知道“你能得到什么”

### **D. 正文规则**

- 段落要短
- 适合列表化、步骤化、清单化
- 不适合大段论述
- 信息密度中等，但阅读要轻

### **E. 结构字段规则**

- 封面：强依赖
- 摘要：可由首段承担
- 标签：重要
- 配图：重要
- 链接：通常不作为核心
- 结构形式：caption + 图片/轮播

### **F. CTA 规则**

- 强度中等
- 结尾或中段都可以
- 类型以关注、收藏、看主页、看下篇为主

### **G. 禁忌规则**

- 不要贴公众号全文
- 不要只有文字没视觉层
- 不要写得太学术

### **H. 成功指标**

- 收藏率
- 点击主页率
- 互动率
- 关注转化

---

## **3）日本 × note × Full Article**

### **A. 最终生效值**

- Length = long
- Goal = read
- Tone = warm / reflective
- Density = medium
- CTA = soft
- Structure = article

### **B. 标题规则**

- 标题必须有
- 长度中等
- 风格偏自然、专栏式、轻柔
- 不要太强营销感

### **C. 开头规则**

- 适合从感受、背景、动机切入
- 首段 2–4 句
- 不必强结论前置

### **D. 正文规则**

- 段落中等
- 可保留完整叙述
- 小标题可有，但不要太密
- 适合完整表达而不是强压缩

### **E. 结构字段规则**

- 封面：可选
- 摘要：可选
- 标签：可少量
- 配图：可有但不宜过多
- 链接：可有
- 结构形式：长文 article

### **F. CTA 规则**

- 强度偏软
- 放结尾最自然
- 类型以“欢迎继续看/关注/分享”更合适

### **G. 禁忌规则**

- 不要标题党
- 不要强销售语气
- 不要把 X 短帖风格直接搬过来

### **H. 成功指标**

- 阅读时长
- 点赞
- 收藏
- 关注
- 外部分享

---

## **4）日本 × X × Teaser**

### **A. 最终生效值**

- Length = short
- Goal = click
- Tone = warm
- Density = low
- CTA = soft
- Structure = post

### **B. 标题规则**

- 通常没有独立标题
- 第一行承担“标题”作用
- 风格偏自然分享，不要硬钩子

### **C. 开头规则**

- 直接一句引子或一句感受
- 1 句起步即可
- 不要太像广告 copy

### **D. 正文规则**

- 信息密度低
- 只保留一个核心点
- 不宜塞太多背景和解释

### **E. 结构字段规则**

- 封面：非必须
- 摘要：正文本身承担
- 标签：可选
- 配图：可有可无
- 链接：适合加母稿链接
- 结构形式：短 post

### **F. CTA 规则**

- 强度偏软
- 常放在结尾
- 类型以“读全文”“刚写了这个”为主

### **G. 禁忌规则**

- 不要复制全文摘要
- 不要过强营销感
- 不要太长

### **H. 成功指标**

- 点击率
- 转发率
- 点赞率
- 跳转 note 比例

---

## **5）美国 × LinkedIn × Opinion**

### **A. 最终生效值**

- Length = medium
- Goal = discuss
- Tone = professional / energetic
- Density = medium
- CTA = soft
- Structure = post / thread-like post

### **B. 标题规则**

- 可无独立标题
- 第一行就是观点开场
- 风格偏判断型、经验型、反常识型

### **C. 开头规则**

- 强烈建议结论前置
- 首段 1–2 句
- 要尽快给出一个可传播的判断

### **D. 正文规则**

- 段落要短
- 中等信息密度
- 适合 3–6 个短段落推进观点
- 不宜写成超长论文

### **E. 结构字段规则**

- 封面：非必须
- 摘要：首段承担
- 标签：不作为核心
- 配图：可选
- 链接：可有，但不要压过正文
- 结构形式：post 为主

### **F. CTA 规则**

- 强度偏软
- 结尾可引导讨论
- 类型以“你怎么看”“欢迎交流”为主

### **G. 禁忌规则**

- 不要照搬 newsletter 全文
- 不要太官腔
- 不要过度铺垫

### **H. 成功指标**

- 展现
- 评论质量
- 转发
- 主页访问
- 私信/线索

---

## **6）德国 × LinkedIn × Opinion**

### **A. 最终生效值**

- Length = medium
- Goal = discuss
- Tone = professional
- Density = high
- CTA = none / soft
- Structure = post

### **B. 标题规则**

- 可无独立标题
- 第一行要明确但克制
- 风格偏理性判断，不要太夸张

### **C. 开头规则**

- 适合先给核心判断
- 首段 1–2 句
- 不要太戏剧化

### **D. 正文规则**

- 段落短中等
- 信息密度高
- 重事实、逻辑、判断
- 少情绪化表达

### **E. 结构字段规则**

- 封面：非必须
- 摘要：首段承担
- 标签：不重要
- 配图：可选
- 链接：可有，但不作为主驱动
- 结构形式：post

### **F. CTA 规则**

- 强度很弱
- 更适合无 CTA 或讨论型 CTA
- 类型以“欢迎讨论”最稳

### **G. 禁忌规则**

- 不要太像销售帖
- 不要太夸张
- 不要强推个人品牌

### **H. 成功指标**

- 高质量互动
- 专业人群触达
- 线索质量
- 评论深度

---

# **四、你现在已经有完整闭环了**

到这里，其实你的策略系统已经形成 4 层闭环：

## **第一层：市场 × 平台画像**

看这个平台在该市场里是不是重要角色

## **第二层：平台 × 任务默认值**

看这个任务在该平台上通常长什么样

## **第三层：市场修正**

看这个国家/地区要对默认值做什么调整

## **第四层：可执行规则**

把最终生效值拆成真正能生成内容的规则

# **第五步：规则引擎配置结构**

我建议你把整个系统拆成 5 类配置对象：

1. **TaskDefinition**
2. **PlatformTaskDefault**
3. **MarketPlatformProfile**
4. **MarketOverride**
5. **ExecutionRuleSet**

这样最清楚。

# **一、总逻辑**

整个系统最终的生成顺序应该是：

## **1）先选主任务**

例如：

- Full Article
- Teaser
- Opinion

## **2）读取平台默认模板**

例如：

- X × Teaser
- note × Full Article
- LinkedIn × Opinion

## **3）叠加市场修正**

例如：

- 日本 × X × Teaser
- 德国 × LinkedIn × Opinion

## **4）生成最终生效值**

例如：

- tone = warm
- structure = post
- cta = soft

## **5）调用执行规则**

把这些参数翻译成：

- 标题规则
- 开头规则
- 结构映射规则
- 输出格式规则

也就是：

- *Final Output
= TaskDefinition
- PlatformTaskDefault
- MarketOverride
- ExecutionRuleSet**

---

# **二、配置对象 1：TaskDefinition**

这个对象定义的是 **主任务本身**。

它是全局通用的，不分国家，不分平台。

## **结构建议**

```
{
  "task_id": "teaser",
  "name": "Teaser",
  "description": "Create a short entry-point version that drives the user to continue reading or click through.",
  "base_intent": "traffic_entry",
  "allowed_goals": ["click", "read", "follow", "subscribe"],
  "allowed_structures": ["post", "caption", "abstract", "note"],
  "default_priority": "distribution"
}
```

## **推荐字段**

| **字段** | **含义** |
| --- | --- |
| task_id | 任务唯一 ID |
| name | 任务名 |
| description | 任务定义 |
| base_intent | 基础意图 |
| allowed_goals | 允许的目标 |
| allowed_structures | 允许的结构形式 |
| default_priority | 更偏 distribution / discussion / conversion |

## **你应该先建的 6 个任务**

- full_article
- summary
- teaser
- opinion
- social_post
- conversion

---

# **三、配置对象 2：PlatformTaskDefault**

这个对象定义的是：

**某个任务在某个平台上的默认模板。**

这就是你第二步那张表落成后的数据结构。

## **结构建议**

```
{
  "platform_id": "x",
  "task_id": "teaser",
  "fit_score": "high",
  "default_attributes": {
    "length": "short",
    "goal": "click",
    "tone": "neutral",
    "density": "low",
    "cta_strength": "soft",
    "structure_form": "post"
  },
  "constraints": {
    "requires_title": false,
    "requires_cover": false,
    "supports_images": true,
    "supports_longform": false,
    "supports_tags": true,
    "supports_links": true
  },
  "notes": [
    "Best used as traffic entry content",
    "Should not be treated as full article carrier"
  ]
}
```

## **推荐字段**

| **字段** | **含义** |
| --- | --- |
| platform_id | 平台 ID |
| task_id | 任务 ID |
| fit_score | 高/中/低/弱 |
| default_attributes | 默认属性维度 |
| constraints | 平台能力约束 |
| notes | 说明 |

## **default_attributes 子字段**

| **字段** | **示例** |
| --- | --- |
| length | short / medium / long |
| goal | click / read / discuss / convert |
| tone | neutral / warm / professional / energetic / reflective |
| density | low / medium / high |
| cta_strength | none / soft / medium / strong |
| structure_form | article / post / thread / caption / abstract / note |

---

# **四、配置对象 3：MarketPlatformProfile**

这个对象定义的是：

**某个平台在某个市场里扮演什么角色。**

它对应你第一步“市场 × 平台画像表”。

## **结构建议**

```
{
  "market_id": "jp",
  "platform_id": "note",
  "importance": "primary",
  "role": ["mother_content", "column", "retention"],
  "market_notes": [
    "Acts as a long-form home base in Japan",
    "Often paired with X and Instagram for discovery"
  ]
}
```

## **推荐字段**

| **字段** | **含义** |
| --- | --- |
| market_id | 市场 ID |
| platform_id | 平台 ID |
| importance | primary / secondary / entry / weak / none |
| role | 平台在该市场承担的角色 |
| market_notes | 简要说明 |

## **role 推荐枚举**

- mother_content
- discovery_entry
- social_distribution
- professional_branding
- search_discovery
- subscription_home
- conversion_surface

---

# **五、配置对象 4：MarketOverride**

这个对象是整套系统最关键的地方之一。

它定义的是：

**在某个市场里，对于“平台 × 任务默认值”要改哪些字段。**

这就是第三步。

## **结构建议**

```
{
  "market_id": "jp",
  "platform_id": "x",
  "task_id": "teaser",
  "override_attributes": {
    "tone": "warm"
  },
  "override_rules": {
    "headline_style": "natural_soft",
    "cta_position": "end",
    "anti_patterns": [
      "hard_sell",
      "mechanical_crosspost"
    ]
  },
  "reasoning": [
    "Japanese X prefers softer, more natural teaser tone"
  ]
}
```

## **推荐字段**

| **字段** | **含义** |
| --- | --- |
| market_id | 市场 ID |
| platform_id | 平台 ID |
| task_id | 任务 ID |
| override_attributes | 对默认属性维度的修正 |
| override_rules | 对执行规则的修正 |
| reasoning | 修正原因备注 |

## **override_attributes 只放“变动项”**

不要重复写所有值。
比如只写：

```
{
  "tone": "warm"
}
```

而不是把 length、goal、density 全重复一遍。

这会让你的系统更干净。

---

# **六、配置对象 5：ExecutionRuleSet**

这个对象对应第四步。
它定义的是：

**最终生效值如何被翻译为真正的生成规则。**

## **结构建议**

```
{
  "platform_id": "linkedin",
  "task_id": "opinion",
  "rules": {
    "title_rule": {
      "required": false,
      "style": "judgment_opening",
      "max_length_hint": 1
    },
    "intro_rule": {
      "type": "conclusion_first",
      "sentence_count": "1-2"
    },
    "body_rule": {
      "paragraph_length": "short",
      "list_friendly": true,
      "subheading_density": "low"
    },
    "cta_rule": {
      "default_position": "end",
      "allowed_types": ["discuss", "connect", "read_more"]
    },
    "format_rule": {
      "output_form": "post",
      "allow_thread_like_flow": true
    }
  }
}
```

## **推荐字段**

### **title_rule**

- required
- style
- max_length_hint
- allow_question
- allow_number
- allow_hook

### **intro_rule**

- type
- sentence_count
- conclusion_first
- background_first

### **body_rule**

- paragraph_length
- list_friendly
- subheading_density
- keep_examples
- compress_background

### **cta_rule**

- default_position
- allowed_types
- forbidden_strength

### **format_rule**

- output_form
- max_section_count
- allow_thread_like_flow
- require_cover
- require_tags

---

# **七、五类对象之间怎么关联**

关系图可以理解成这样：

## **1. TaskDefinition**

定义任务是什么

## **2. PlatformTaskDefault**

定义这个任务在平台上的默认模板

## **3. MarketPlatformProfile**

定义平台在市场里的角色和重要性

## **4. MarketOverride**

定义市场对默认模板的修正

## **5. ExecutionRuleSet**

定义最终怎么输出

---

# **八、生成流程怎么写**

我建议你的生成流程按下面跑：

## **Step 1**

用户输入：

- market = JP
- platform = X
- task = teaser

## **Step 2**

系统读取 `TaskDefinition(teaser)`

## **Step 3**

系统读取 `PlatformTaskDefault(X, teaser)`

得到默认值：

```
{
  "length": "short",
  "goal": "click",
  "tone": "neutral",
  "density": "low",
  "cta_strength": "soft",
  "structure_form": "post"
}
```

## **Step 4**

系统读取 `MarketOverride(JP, X, teaser)`

得到修正项：

```
{
  "tone": "warm"
}
```

## **Step 5**

合并后得到最终生效值：

```
{
  "length": "short",
  "goal": "click",
  "tone": "warm",
  "density": "low",
  "cta_strength": "soft",
  "structure_form": "post"
}
```

## **Step 6**

调用 `ExecutionRuleSet(X, teaser)`
再结合最终生效值，生成真正输出。

# **九、推荐的 ID 设计**

为了后面好维护，我建议你全部用稳定 ID。

## **market_id**

- cn_mainland
- tw
- jp
- kr
- us
- uk
- de
- fr
- in
- id
- br
- mx
- sa
- ae

## **platform_id**

- wechat_oa
- zhihu
- xiaohongshu
- toutiao
- note
- x
- instagram
- line
- naver_blog
- brunch_story
- linkedin
- substack
- medium
- reddit
- whatsapp_telegram

## **task_id**

- full_article
- summary
- teaser
- opinion
- social_post
- conversion

---

# **十、优先级和继承逻辑**

你后面一定要有优先级，不然规则会冲突。

我建议优先级是：

## **最高优先级**

用户手动指定参数

## **第二优先级**

MarketOverride

## **第三优先级**

PlatformTaskDefault

## **最低优先级**

TaskDefinition 的基础约束

也就是：

**user input > market override > platform default > task base**

这条必须写死。

---

# **十一、一个完整示例**

下面我给你一个完整实例。

## **日本 × X × Teaser**

### **TaskDefinition**

```
{
  "task_id": "teaser",
  "base_intent": "traffic_entry"
}
```

### **PlatformTaskDefault**

```
{
  "platform_id": "x",
  "task_id": "teaser",
  "fit_score": "high",
  "default_attributes": {
    "length": "short",
    "goal": "click",
    "tone": "neutral",
    "density": "low",
    "cta_strength": "soft",
    "structure_form": "post"
  }
}
```

### **MarketPlatformProfile**

```
{
  "market_id": "jp",
  "platform_id": "x",
  "importance": "primary",
  "role": ["discovery_entry", "social_distribution"]
}
```

### **MarketOverride**

```
{
  "market_id": "jp",
  "platform_id": "x",
  "task_id": "teaser",
  "override_attributes": {
    "tone": "warm"
  },
  "override_rules": {
    "headline_style": "natural_soft"
  }
}
```

### **ExecutionRuleSet**

```
{
  "platform_id": "x",
  "task_id": "teaser",
  "rules": {
    "intro_rule": {
      "type": "single_hook",
      "sentence_count": "1"
    },
    "body_rule": {
      "paragraph_length": "short"
    },
    "cta_rule": {
      "default_position": "end"
    },
    "format_rule": {
      "output_form": "post"
    }
  }
}
```

---

# **十二、你现在可以怎么推进**

最合理的推进顺序是：

## **第一阶段**

先把 6 个 TaskDefinition 定完

## **第二阶段**

先做 10–15 个核心平台的 PlatformTaskDefault

## **第三阶段**

只做重点市场的 MarketPlatformProfile

## **第四阶段**

只做高价值组合的 MarketOverride

## **第五阶段**

补 ExecutionRuleSet

这样不会爆炸。

---

# **十三、最后一句总结**

你这个系统真正的核心不是“写几个模板”，而是：

**用“任务定义 → 平台默认 → 市场修正 → 执行规则”的四段式结构，把全球多平台分发变成一个可维护的规则引擎。**