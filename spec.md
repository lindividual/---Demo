# Wallet Import Demo Spec

## 1. 目标

本 demo 用于演示移动端加密货币钱包导入流程，支持两类导入输入：

- BIP39 英文助记词
- Ethereum 私钥（hex / WIF）

目标不是覆盖完整钱包产品能力，而是把“输入、识别、编辑、校验、导入地址展示”这一条路径做成一个可运行、可验证的交互样例。

## 2. 核心设计原则

- 只有一个主输入工作区，不提供手动模式切换。
- 系统根据用户输入内容自动判断当前输入更像“助记词”还是“私钥”。
- 助记词输入区和编辑区是同一个工作流，而不是两个割裂区域。
- 用户输入一个词时，不应过早出现下一个空词卡。
- 只有当前词被确认后，下一个词位才出现。
- 页面样式保持轻量和原生感，不使用过重卡片层级。
- 导入前必须完成格式和合法性校验。
- 导入成功后展示 `0x` 开头的以太坊地址。

## 3. 页面结构

页面由 3 个主要区域组成：

### 3.1 标题区

- 标题文案：`输入助记词或私钥`
- 副文案：展示当前自动识别状态
- 示例：
  - `输入后自动识别`
  - `已自动识别为助记词 · 12 词`
  - `已自动识别为私钥`

### 3.2 主工作区

包含以下元素：

- 自动识别状态文案
- 主输入/编辑区域
- 工具按钮区
  - 空态显示 `粘贴`
  - 存在任意输入内容后显示 `清空`
- 校验提示文案
- 助记词候选词横向列表
- 错误提示

### 3.3 结果区

- `确认导入` 按钮
- 导入结果卡片
- 成功后展示派生出的 Ethereum 地址
- 提供复制地址按钮

## 4. 自动识别规则

输入类型由 `detectImportMode(value)` 判断。

### 4.1 返回值

- `mnemonic`
- `privateKey`
- `unknown`
- `empty`

### 4.2 助记词识别规则

输入满足以下任一条件时优先识别为助记词：

- 通过分词后，单词数大于等于 2
- 全部为英文字母

### 4.3 私钥识别规则

输入满足以下任一条件时识别为私钥：

- 以 `0x` 或 `0X` 开头
- 符合 WIF 外观规则：Base58 字符集、长度 51-52、前缀命中 `5` / `K` / `L` / `9` / `c`
- 去掉空白后是纯十六进制，且长度明显大于单个助记词长度
- 去掉空白后是纯十六进制

### 4.4 识别优先级说明

- 多个以空格分隔的英文单词，优先视为助记词
- 明显是十六进制串或 WIF 串的内容，优先视为私钥
- 空内容视为 `empty`

## 5. 助记词输入模型

### 5.1 数据结构

- `words: string[24]`
  - 固定长度 24 的数组
  - 存放每个助记词槽位的值
- `starterDraft: string`
  - 用于“第一个词尚未确认”时的草稿输入
- `activeWordIndex: number`
  - 当前聚焦词位

### 5.2 首词草稿态

当尚未确认任何助记词时，界面展示一个单独的多行文本输入框，而不是直接展示词卡网格。

原因：

- 防止用户刚输入一个字母，界面就重排为词卡网格，导致焦点丢失
- 更符合移动端输入直觉
- 更接近原生输入助记词的体验
- placeholder 和正文都使用接近原生输入框的正常字号
- placeholder 允许换行显示，不使用超大展示型字重

### 5.3 首词进入词卡的时机

只有以下事件发生时，首词草稿才会进入词卡模式：

- 用户按下空格
- 用户按下回车
- 用户点击候选词
- 用户粘贴整段助记词

输入单个字母或持续编辑首词时，不切换到词卡模式。

### 5.4 后续词输入规则

词卡模式下，每个词位都独立输入。

规则如下：

- 当前词位仅在自身被确认后，才显示下一词位
- 用户只输入一个字母时，不提前渲染下一个空词卡
- 按空格或回车时，视为确认当前词并跳转到下一词
- 点击候选词时，视为确认当前词并跳转到下一词
- 在某词位粘贴多词内容时，按顺序拆分填入后续槽位

## 6. 助记词词卡展示规则

### 6.1 词卡数量

助记词模式下，词卡数量动态决定，不会一次性渲染 12 或 24 个空输入框。

渲染规则：

- 至少显示 1 个输入位置
- 显示到“当前已确认的最后一个词位”或“当前活动词位”为止
- 不提前多渲染一个未来词位
- 在移动端宽度下默认按 3 列展示词卡

### 6.2 词位编号

每个词卡都有序号展示：

- `01`
- `02`
- `03`

序号用于帮助用户定位和纠错。

展示要求：

- 序号字号小于助记词正文
- 序号不使用单独背景色块
- 单个词卡在移动端优先为紧凑排版

## 7. 助记词候选词推荐

### 7.1 数据来源

- 使用 BIP39 English Wordlist

### 7.2 推荐规则

- 根据当前活动词位的前缀实时筛选
- 最多展示前 8 个候选词
- 候选词列表横向滚动显示

### 7.3 候选词点击行为

点击候选词后：

- 当前词位被候选词填充
- 当前词位视为确认
- 自动移动焦点到下一词位

如果当前还处于首词草稿态：

- 候选词会先生成第 1 个词卡
- 然后自动聚焦到第 2 个词位

## 8. 助记词数量推断

系统不提供手动切换 `12 词 / 24 词`。

推断规则如下：

- 默认按 12 词目标处理
- 当以下任一条件满足时，切换为 24 词目标：
  - 已使用词位超过第 12 位
  - 当前活动词位超过第 12 位
  - 已填写单词数超过 12

## 9. 助记词校验规则

### 9.1 单词合法性

每个非空单词必须在 BIP39 English Wordlist 中。

如果某个词不在词表中：

- 对应词卡标记为错误态
- 错误提示显示第一个非法词位编号

### 9.2 完整性

在当前目标数量下：

- 12 词模式必须完整填满前 12 个词位
- 24 词模式必须完整填满前 24 个词位
- 中间存在空位时视为不完整

### 9.3 校验和

当目标数量完整且全部单词合法后：

- 使用 BIP39 校验和校验
- 校验通过才允许导入

## 10. 私钥输入模型

### 10.1 输入形式

支持三种表现形式：

- `0x` 开头的 32 字节十六进制私钥
- 不带 `0x` 的 64 位十六进制私钥
- WIF 编码私钥

### 10.2 规范化

内部先通过 `parsePrivateKey(value)` 解析。

如果输入本身是 hex：

- 通过 `normalizePrivateKey(value)` 规范化为 `0x` + 64 位 hex

如果输入为 WIF：

- 先进行 Base58Check 解码
- 校验版本字节与 checksum
- 提取内部 32 字节原始私钥
- 再转成 `0x` + 64 位 hex
- 后续统一按 Ethereum 私钥继续走导入流程

### 10.3 私钥校验

如果输入为 hex，校验项包括：

- 只能包含 `0-9`、`a-f`、`A-F`、空白、可选 `0x`
- 长度必须是 32 字节
- 最终通过 `ethers.isHexString(value, 32)` 校验

如果输入为 WIF，还需要满足：

- Base58 字符集合法
- 长度符合 WIF 规则
- Base58Check checksum 正确
- 版本字节合法
- 可正确提取出 32 字节 secp256k1 私钥

说明：

- 当前 demo 虽然接受 WIF，但导入后的结果仍然展示 Ethereum 地址
- WIF 仅作为“另一种私钥输入编码”被接受，不代表切换到 Bitcoin 钱包语义

## 11. 模式切换行为

### 11.1 助记词 -> 私钥

在助记词首词输入态或单词输入态中，如果当前输入明显符合私钥规则，且没有其他已填写词位，则自动切换到私钥输入态。

### 11.2 私钥 -> 助记词

在私钥输入态中：

- 如果用户输入内容被识别为多个单词
- 或者内容带空格并更像助记词

则自动切换回助记词模式，并按单词拆分。

### 11.3 清空

点击 `清空` 按钮后：

- 清空助记词数组
- 清空首词草稿
- 清空私钥输入
- 清空导入结果
- 回到默认初始输入态

### 11.4 粘贴按钮

空态下显示 `粘贴` 按钮。

行为规则：

- 点击后尝试读取系统剪贴板文本
- 如果剪贴板为助记词，则走助记词拆分流程
- 如果剪贴板为私钥，则走私钥识别流程
- 如果剪贴板为空或无法识别，则给出错误提示

显隐规则：

- 只要页面中没有任何输入内容，就显示 `粘贴`
- 用户开始手动输入后，`粘贴` 按钮消失
- 页面存在任意输入内容时，显示 `清空` 按钮

### 11.5 状态机图

```mermaid
stateDiagram-v2
    [*] --> Idle
    Idle --> MnemonicStarter: input letter
    Idle --> PrivateKeyEditing: input hex/private key
    Idle --> MnemonicEditing: paste mnemonic

    MnemonicStarter --> MnemonicStarter: continue typing current word
    MnemonicStarter --> MnemonicEditing: space / enter / choose suggestion
    MnemonicStarter --> MnemonicEditing: paste mnemonic
    MnemonicStarter --> PrivateKeyEditing: input matches private key
    MnemonicStarter --> Idle: clear

    MnemonicEditing --> MnemonicEditing: edit current word
    MnemonicEditing --> MnemonicEditing: confirm word and move next
    MnemonicEditing --> MnemonicEditing: paste multiple words
    MnemonicEditing --> PrivateKeyEditing: current input matches private key and no other words
    MnemonicEditing --> MnemonicReady: target count complete and checksum valid
    MnemonicEditing --> Idle: clear all words

    MnemonicReady --> MnemonicEditing: modify any word
    MnemonicReady --> ImportedFromMnemonic: confirm import
    MnemonicReady --> Idle: clear

    PrivateKeyEditing --> PrivateKeyEditing: continue typing private key
    PrivateKeyEditing --> PrivateKeyReady: private key valid
    PrivateKeyEditing --> MnemonicEditing: input becomes mnemonic
    PrivateKeyEditing --> Idle: clear

    PrivateKeyReady --> PrivateKeyEditing: modify private key
    PrivateKeyReady --> ImportedFromPrivateKey: confirm import
    PrivateKeyReady --> Idle: clear

    ImportedFromMnemonic --> MnemonicEditing: edit mnemonic again
    ImportedFromMnemonic --> Idle: clear

    ImportedFromPrivateKey --> PrivateKeyEditing: edit private key again
    ImportedFromPrivateKey --> Idle: clear
```

状态说明：

- `Idle`
  - 初始空态，没有助记词也没有私钥内容
- `MnemonicStarter`
  - 首词草稿态，只输入当前第一个词，不展示后续空词位
- `MnemonicEditing`
  - 助记词词卡编辑态，可逐词输入、修正、粘贴拆分
- `MnemonicReady`
  - 助记词数量完整且 checksum 校验通过，可导入
- `PrivateKeyEditing`
  - 私钥编辑态，正在输入或修正 hex / WIF 私钥
- `PrivateKeyReady`
  - hex / WIF 私钥格式完整且合法，可导入
- `ImportedFromMnemonic`
  - 助记词导入成功，结果区展示地址
- `ImportedFromPrivateKey`
  - 私钥导入成功，结果区展示地址

## 12. 导入逻辑

### 12.1 助记词导入

满足以下条件才允许导入：

- 单词数量完整
- 所有单词都在词表中
- BIP39 校验和通过

导入方式：

- 使用 `Wallet.fromPhrase(mnemonicPhrase)`

### 12.2 私钥导入

满足以下条件才允许导入：

- 私钥格式合法
- 长度合法
- hex 私钥可直接通过 `ethers` 校验
- WIF 私钥可成功解码并提取 32 字节私钥

导入方式：

- 如果输入为 hex，使用规范化后的 hex 私钥
- 如果输入为 WIF，先解码为 hex 私钥
- 最终统一使用 `new Wallet(normalizedPrivateKey)`

### 12.3 导入结果

导入成功后展示：

- Ethereum 地址
- 导入模式标签：`助记词导入` 或 `私钥导入`
- 复制按钮

## 13. 按钮状态规则

### 13.1 确认导入按钮

按钮仅在以下情况下可点击：

- 助记词模式：助记词完整且校验通过
- 私钥模式：私钥格式合法

否则按钮为禁用态。

### 13.2 复制地址按钮

仅在导入成功后显示。

点击后：

- 成功：按钮文案变为 `已复制`
- 失败：按钮文案变为 `复制失败`

## 14. 错误与提示文案

### 14.1 助记词提示

- 初始态：提示可直接粘贴完整助记词或逐个输入
- 首词草稿态：提示按空格或点候选词进入下一项
- 单词非法：指出第一个非法词位
- 未填满：显示已输入数量
- checksum 失败：提示顺序或拼写可能有误
- 校验通过：提示可以导入

### 14.2 私钥提示

- 初始态：提示支持 `0x`、64 位 hex、WIF 私钥
- 长度不足：提示还差多少字符
- 长度过长：提示存在多余字符
- hex 非法：提示当前输入既不是合法 hex，也不是合法 WIF
- WIF 校验失败：提示内容不完整或 checksum 错误
- 校验通过：提示可以导入

## 15. 移动端交互要求

- 首屏宽度按手机尺寸优先设计
- 主交互路径保持单手可完成
- 主按钮固定为大尺寸圆角按钮
- 空态下优先暴露 `粘贴`，非空态下优先暴露 `清空`
- 候选词列表横向滚动，适配移动键盘上方区域
- 助记词词卡使用较大的触控面积
- 助记词词卡在移动端默认采用 3 列紧凑布局
- 首个输入区使用多行文本框，placeholder 可自然换行
- 输入区避免频繁重排，防止光标和焦点丢失

## 16. 当前实现边界

当前实现刻意只覆盖 demo 级能力，不包含以下内容：

- 多链地址展示
- 多账户派生列表
- 密码设置
- 本地加密存储
- 生物识别
- 助记词语言切换
- 高级私钥格式兼容

## 17. 对应实现文件

- 主逻辑：`src/App.tsx`
- 样式：`src/styles.css`
