# FormulaDesk · 公式输入台

离线可视化 LaTeX 编辑器。边输入边看公式，再复制到 AI 对话、Markdown 或文档。

**不需要安装、账号、API Key 或后台服务。** 提供 Windows 置顶浮窗和独立网页两种入口，网页脚本与字体全部内嵌。
[English overview](README.en.md) · [快速使用](docs/QUICKSTART.md) · [兼容性与边界](docs/compatibility.md)

[下载便携版](https://github.com/hezhiheng1999/FormulaDesk/releases/latest) · [GitHub 仓库](https://github.com/hezhiheng1999/FormulaDesk) · [GitHub Actions](https://github.com/hezhiheng1999/FormulaDesk/actions)

![FormulaDesk Windows 浮窗](docs/images/windows.jpg)

## 适合谁

- 想用分数、上下标、积分、矩阵表达问题，又不想先背完整 LaTeX 的学习者。
- 希望检查公式结构后，再把文本带入 AI 对话的研究者和教师。
- 需要本地、可移动、无需软件安装的简短公式输入工具的使用者。

它提供公式文本，不嵌入或修改目标应用的输入框，也不连接任何 AI 服务。目标是否渲染 LaTeX、模型是否理解正确，需要在目标应用里核对。它不替代完整 LaTeX 文档系统、符号计算器、MathType 或 OCR。

## 获取与打开

**Windows 浮窗：** 从[发布页](https://github.com/hezhiheng1999/FormulaDesk/releases/latest)下载 `formuladesk-1.9.0-win-x64.zip`，完整解压到可写文件夹，双击 `FormulaDesk.exe`。需要 Windows 10/11 x64、.NET Framework 4.8 系列及系统 WebView2 Runtime；本机实测 Windows 11。浮窗默认置顶，点击图钉可关闭；复制后点击目标应用输入框粘贴。Release 单独附带的 EXE 是主程序，需要 ZIP 中的同目录资源和组件，不能单独运行。

**独立网页：** 下载 `formuladesk-1.9.0-portable.zip`，完整解压，双击 `index.html`。Windows 也可双击 `open-formuladesk.cmd`。不要直接运行压缩包内的文件。

如果拿到的是已制作好的 source ZIP，其中也带有成品 HTML，可以直接打开。通过 Git 克隆源码则先按下面步骤构建；仓库不保存自动生成的 HTML。

**从源码构建：** 安装好的 Python 3.10+ 即可，不需要 pip 或 npm 依赖：

~~~text
python build.py
~~~

生成 `index.html`。Node.js 20+ 只用于测试，不是日常运行要求。固定版本依赖已放在 vendor/，普通构建不联网。

若系统将 HTML 打开成文本，右键选择“打开方式”，使用浏览器。建议先用 Edge 或 Chrome；平台与实测范围见[兼容性说明](docs/compatibility.md)。

## 使用

1. 在公式区打字，或用分数、根号、上下标等模板与数学键盘。选中方框后可接着插入下一层模板，按 Tab 跳到下一处。可以按 Enter 换行，也可删除光标所在的公式行。
2. 可在公式框粘贴已有 LaTeX 继续编辑，也可在源码区粘贴。支持裸源码、完整的数学分隔符和单个 LaTeX 代码块。
3. 在“补充说明”写上变量含义、单位或问题。
4. “复制公式与说明”会添加先复述公式、指出歧义的提示；“仅复制 LaTeX”只复制公式。Ctrl/Command+Enter 也可发起复制。
5. 在目标输入框粘贴，核对文本后再发送。工具不会自动发送内容。

**自动复制无效时：** 点击“手动复制”，待文本选中后按 Ctrl/Command+C，再粘贴。工具不读取剪贴板来检查内容；API 成功提示也不能替代在目标输入框核对。

清空或载入示例会替换当前公式与说明，可通过“恢复上次内容”找回最近一次替换前的完整内容。公式内的撤销/重做用于可视化公式编辑，不是永久历史记录。

### 公式库与矩阵

常用公式包含 12 个领域，可搜索、翻页。相干光通信有 42 条预设，每条一个关系，其他领域各 30 条。在“管理”里可以新增领域和公式，直接输入公式，修改内置或自建公式的名称、LaTeX 和说明，重命名领域及调整顺序。点击“保存修改”集中保存；“取消修改”放弃本轮修改。浏览和管理库不会替换当前工作区，只有载入公式时才替换。

矩阵按钮可选择 1–10 行、1–10 列和括号后插入。光标放在已有矩阵中，可在当前行列前后添加，或确认删除当前行列；支持撤销、重做及恢复上次完整内容。[操作与迁移说明](docs/QUICKSTART.md)

### Windows 浮窗与关窗恢复

- 按 `Ctrl+Alt+F` 唤出浮窗。在浮窗内再按一次会隐藏，公式、说明、面板和图钉状态随窗口保留。关闭按钮退出程序。
- 同一用户、同一登录会话中，再次启动同目录的 EXE 会显示已有窗口。其他便携目录可独立运行，热键已被占用时会提示原因。
- Windows 浮窗正常关闭时保存公式区的原始 LaTeX，下次启动自动恢复。清空后关闭则恢复为空。补充说明请在关闭前复制。[快速使用](docs/QUICKSTART.md)

### 文本渲染

展开“文本渲染”，在源码区输入或粘贴 Markdown。`\frac{a}{b}` 这样的 LaTeX 公式可以单独写一行，也可以写在正文中。源码可选中复制，内容在本次打开期间保留，关闭前请复制需要留下的文字。[支持的写法和混排示例](docs/QUICKSTART.md#文本渲染)

## 鲁棒性与数据保护

- 公式和说明各限 10000 个 JavaScript 字符单位（UTF-16 代码单元），显式括号分组和连续控制指令各限 64。超限保留原文，并暂停相应操作，不截断输入。
- 未完成或未识别的源码暂停预览，不用自动补全后的模型覆盖原文。
- 链接和 HTML 扩展只作为源码保存；公式链接、朗读、远程字体与计算引擎入口被禁用。
- 复制请求处理中避免重复请求；内容变化后会说明复制的是点击时的内容。
- 排版组件不可用时仍可编辑、复制原始 LaTeX。
- 未复制内容离开页面时尝试触发浏览器提醒；提醒受浏览器限制，不是备份。
- 编辑区内可直接复制；示例按领域切换，每页 6 个。下方的 LaTeX 源码与补充说明默认收起，宽窗口展开后并列，窄窗口上下排列。

独立网页关闭或刷新前请复制需要保留的内容。工具不校验数学推导、物理单位或模型答案是否正确。

## 离线与隐私

运行资源全部内嵌，内容策略禁止网络连接、外部资源和表单提交。工具不调用 AI API 或自动读取剪贴板。复制操作写入系统剪贴板。

浮窗在程序旁的 `FormulaDesk.last-formula.json` 明文保留一份最近关窗公式。公式库有自己的保存操作：浮窗写入程序旁的 `FormulaDesk.library.json`，网页写入当前浏览器的本地存储。两种入口均可导入、导出同一种 JSON 库备份。清理浏览器数据或迁移前请导出。

将公式粘贴到外部应用之后，后续数据处理由目标应用负责。系统剪贴板可能被其他应用访问。完整说明与报告方式见 [SECURITY.md](SECURITY.md)。

## 更新、卸载与再次打开

Windows 浮窗直接再次运行 EXE，网页可加入浏览器收藏。移动文件夹后可能要重新收藏。更新时将新版完整解压到单独文件夹，验证后再替换旧版。Windows 运行缓存位于同目录 `WebView2Data`。退出后删除解压目录即可卸载，其中的最近公式和自定义库也会随目录删除。

旧本地名称 `公式输入台.html` 与同名启动文件仍可使用；构建会生成与 index.html 内容相同的兼容文件。

## 开发、测试和发布

~~~text
node --test
python -m unittest discover -s tests -p "test_*.py"
python build.py
python checks/check_bundle.py
~~~

测试没有需要安装的第三方依赖。构建核对固定 MathLive 包的完整文件清单与哈希，使用原子替换写入 UTF-8/LF 的 HTML。制作新版发布包另按[发布说明](docs/releasing.md)执行，不作为日常检查步骤。

[项目状态与架构](docs/project-context.md) · [开发说明](docs/development.md) · [测试结果与手动检查](docs/testing.md) · [贡献指南](CONTRIBUTING.md)

GitHub Actions 提供跨系统构建与测试任务，实际结果见[运行记录](https://github.com/hezhiheng1999/FormulaDesk/actions)。检查与具体提交绑定；跨系统构建通过也不代表这些系统上的浏览器交互均已验证。

## 许可证与依赖

项目代码采用 [MIT](LICENSE)。基于 [MathLive](https://github.com/arnog/mathlive) 0.111.1，字体随其发布包提供。所有依赖固定版本，保留完整性记录和[第三方声明](THIRD-PARTY-NOTICES.txt)。自有代码、依赖和字体的许可证也嵌入成品 HTML。

Windows 包另含固定版本 Microsoft.Web.WebView2 SDK 1.0.4314.35 的运行组件及 licenses/ 下的许可证和声明；系统 WebView2 Runtime 不随包分发。

