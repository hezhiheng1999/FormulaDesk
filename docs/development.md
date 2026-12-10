# 开发与构建

网页版构建需要 Python 3.10+，测试需要 Node.js 20+。运行资源已固定并包含在 vendor/，普通 HTML 构建离线完成。

```text
src/core.js        输入规则、分隔符处理、长度/嵌套边界与复制文本
src/app.js         MathLive、DOM、剪贴板、恢复与离开提醒
src/examples.js    按领域分类的公式示例，与 app.js 合入同一应用脚本
src/library.js     公式库格式、限额、唯一 ID、原文往返与排序
src/library-ui.js  浏览/管理副本、显式保存、导入导出与恢复
src/matrix.js      固定 MathLive 矩阵定位、尺寸及可撤销结构操作
src/text-preview.js  文本渲染栏的 Markdown 子集、独立和行内公式识别、静态 MathLive 预览
src/template.html  页面语义与控件
src/app.css        响应式布局
vendor/           MathLive 固定版本与字体，禁止手动修改
build.py          校验依赖并原子生成独立 HTML
tests/            Node 规则/真实解析器测试与 Python 构建测试
checks/           独立成品检查与本机浏览器预览
tools/            按白名单制作与检查公开发布包
.local-history/   本机迁移、归档与接手资料，不进入公开包
```

运行 `python build.py` 生成 index.html 与旧名称兼容文件。两者内容相同。UTF-8、LF 换行和内嵌资源固定；同一源码应得到相同 HTML 哈希。

`dependency-receipt.json` 记录公开 npm 包来源、固定 SHA-512 和全部 24 个资产的 SHA-256。构建要求清单身份正确、没有重复/漏项、所有资产哈希正确、20 个字体引用齐全。校验失败不会覆盖已有成品。完成全部渲染后才写同目录临时文件，再原子替换单个输出。

首次缺少 vendor/ 时，可显式运行 `python build.py --fetch-vendor`。它只下载固定的公开 npm 发布包，先核对完整性，在临时目录准备必需文件，再移入 vendor/；已存在的 vendor/ 不会覆盖。普通构建不联网。不要为解决校验失败而自动改写 receipt。

日常自动检查：

```text
node --test
python -m unittest discover -s tests -p "test_*.py"
python build.py
python checks/check_bundle.py
```

Python 测试在项目内创建独立临时副本，不修改真实 vendor/；失败注入模拟资产损坏、清单漏项与原子替换失败。独立成品检查在 `python -O` 下仍有效。

仅文档修改核对内容与链接即可；功能修改还需验证对应交互。当前结果和历史发布证据分别见[测试说明](testing.md)。若 Windows 的 `python` 命令落到不可用的应用执行别名，请使用已安装解释器的完整路径运行相同命令，无需修改项目或安装依赖。

浏览器预览：`python checks/preview.py`。只绑定 127.0.0.1，终端显示临时地址，结束后按 Ctrl+C。`--fixtures` 另外启用明确标注的复制拒绝/延迟、组件缺失及指针拖选测试页面；这些页面用于测试，不进入便携包。指针夹具在浏览器中向真实键盘节点发送按下、长按、移入和释放事件，用于验证拖选路径，不等同于完整原生鼠标移动实测。

CI 定义在 `.github/workflows/ci.yml`，使用只读仓库权限、不保存 checkout 凭据，第三方 Actions 固定到提交。在三类系统和两种 Python 版本运行测试、离线构建与独立成品检查；`v` 开头的版本标签另外执行发布打包并检查验证报告绑定。日常分支推送可保留已发布版本的历史报告，打包器的拒绝条件仍由 Python 测试覆盖。具体提交的执行结果见 [GitHub Actions](https://github.com/hezhiheng1999/FormulaDesk/actions)，配置文件本身不是通过证据。

发布脚本要求 docs/verification.json 的版本、HTML 哈希和字节数与当前构建一致，避免把旧验证报告与新成品一起发布。这只检查报告绑定关系，不会替维护者重新执行浏览器测试；运行行为改变后，应实际复测并更新报告。

`python tools/package_release.py` 会生成并替换同版本的 dist/ 文件，不属于日常检查。dist/ 可保留不同版本的 ZIP，汇总清单与报告对应最近制作的版本；新版打包前归档旧汇总文件，保留历史 ZIP。文档整理不重新打包，新版本按[发布说明](releasing.md)执行。

依赖升级时请核对上游公开版本、包完整性、资产清单和许可证，然后重跑测试与浏览器检查。MathLive 的 URL、朗读和下载入口必须保持禁用。新增能力不要依赖未记录的全局安装或某位开发者的文件路径。

## Windows 浮窗构建

[Windows 构建入口](../tools/build_windows.py) 使用系统 .NET Framework x64 C# 编译器编译 [宿主源码](../src/windows/Program.cs)，并把原版居中 f 图标嵌入 EXE。使用者需要 Windows 10/11 x64、.NET Framework 4.8 系列和系统 WebView2 Runtime，完整解压后双击 FormulaDesk.exe。标题栏图钉在最小化按钮左侧，默认开启置顶，蓝色直立和灰色倾斜分别表示开启和关闭。Alt+空格或右键标题栏也可打开窗口菜单。首次运行在解压目录内生成 WebView2Data 缓存，输入在当前窗口中编辑和复制。

开发者先从微软 NuGet 取得 Microsoft.Web.WebView2 1.0.4314.35 的 nupkg。构建脚本每次核对固定的整包 SHA-512，再使用其 net462 托管程序集和 x64 loader。指定本地 SDK 文件和输出目录即可离线重建；产品版本从 package.json 写入 EXE 和文件清单。

```text
python tools/build_windows.py --sdk-package path/to/microsoft.web.webview2.1.0.4314.35.nupkg --output .local-history/windows-trial
```

产物包括 FormulaDesk/FormulaDesk.exe、windows-manifest.json 和版本化的 win-x64 ZIP。正式发布还需按[发布说明](releasing.md)将整个构建目录交给公开白名单打包器，绑定 EXE、SDK 与已验证 HTML，排除运行缓存。网页仍由 build.py 从 src/ 生成。发布状态见 [FD-002 任务记录](tasks.md)。

Windows 浮窗使用 WinForms PerMonitorV2 配置。宿主以 96 DPI 逻辑单位保存面板收起基线，网页上报的 CSS 尺寸仅按 devicePixelRatio 转换一次。单实例使用会话内具名互斥量和自动重置信号，名称根据实际便携目录和用户 SID 的哈希生成。

浮窗启动时，页面向宿主请求 `FormulaDesk.last-formula.json`，收到结果后开放编辑，通过现有原文和预览流程恢复。用户关闭窗口时，宿主先停用 WebView 输入，再调用固定的 `FormulaDeskClose.capture()` 同步读取公式原文及说明和库的未保留状态。确认关闭后才由 `FormulaStateStore.cs` 原子替换单一记录。启动读失败时保留文件，后续关窗经明确选择才会覆盖。文件只包含 JSON 字符串编码的原文，编译与公开源码白名单包含存储类，运行数据在包之外。

公式库与矩阵的格式和接口见 [FD-005 设计](fd-005-design.md)及[计划](fd-005-plan.md)。`LibraryStore.cs` 对默认库、备份及导入文件执行 UTF-8/大小/格式信封检查；完整目录由 JavaScript 模型检查。库文件操作可阻止关窗，库未保存状态在关窗时独立检查。普通启动不创建库文件，保存采用同目录原子替换；恢复已被前端判为损坏的文件时单独归档，不覆盖有效备份。

库管理确认框使用 Windows 原生对话框，避免 WebView 默认对话框在 400 像素视图中裁切按钮。宿主关闭默认脚本对话框，以 `ScriptDialogOpening` 接收已校验来源的请求，通过 deferral 和 `BeginInvoke` 离开 WebView 回调后显示；只有明确确认才调用 `Accept()`。[WebView2 接口说明](https://learn.microsoft.com/en-us/dotnet/api/microsoft.web.webview2.core.corewebview2settings.aredefaultscriptdialogsenabled)

固定 MathLive 的加行命令自动创建输入空位，加列命令只创建空单元格。矩阵控制器在同一次撤销事务中，仅为新增列插入 `\placeholder{}`，然后选择光标所在行的新格；保留原有单元格内容，不重写整条公式。

矩阵上下文使用固定 0.111.1 的模型接口；结构命令本身没有完整的操作后撤销快照，控制器为每次增删记录一次完成状态。升级 MathLive 时需实际复测嵌套矩阵定位、增删与撤销/重做，不仅检查模板字符串。私有库、备份和运行缓存均不在发布白名单中。

文本渲染栏使用普通 textarea 作为临时源码，Markdown 仅用预定义的静态 DOM 元素和文字节点呈现。公式复用 core.js 的输入保护和固定 MathLive 的静态渲染，检查生成的节点和属性后才加入预览。升级 MathLive 后需复验分式、宽箭头、对齐和矩阵等输出。源码和状态都留在面板中，桌面宿主仅接收面板布局尺寸。

FD-006 的空参数沿用 0.111.1 的分支和撤销快照。载入或插入 LaTeX 时，控制器从已解析的分子、分母、根式和上下标分支定位空参数，在编辑模型中放置可选中的方框。尚未编辑的方框按原空参数导出，源码、复制和关窗记录取普通 LaTeX。使用键盘填写选中的空位时，组件会先记录一次删除，再记录一次输入，控制器将同一次按键形成的两步合并。

升级排版器时可用 `\frac{\sqrt{}}{x_{}^{2}}` 复核。粘贴后应见两个方框，直接复制应保留输入。填写根号、撤销一次，应回到粘贴时的源码和选区。删除空下标应保留上标 2。另选中 x 点击数学键盘的可填写幂键，指数应当是一个新空位。

多行编辑从固定 MathLive 模型定位公式数组及当前行、列。Enter 把光标右侧的同级内容移到新行，公式行删除保留同一数组的其余行。按退格或 Delete 时，只有整行都没有公式内容才执行删行。矩阵与分段函数仍使用各自的结构。复验时应覆盖普通退格清空一行之后再删行，第一次撤销应还原空行。

逐行粘贴的文本在预览和复制时转换为 gathered。源码区和关窗记录保留原输入，直到实际修改公式行。已带 TeX 环境的多行输入按对应结构解析。全选替换或清空时重置数组根节点，避免下一个公式被并入旧对齐环境。
