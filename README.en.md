# FormulaDesk

A portable, offline visual LaTeX editor for AI conversations and documents. Write math with a keyboard or visual templates, inspect the result, and copy text into your preferred application.

[中文说明](README.md) · [License](LICENSE) · [Security](SECURITY.md)

[Downloads](https://github.com/hezhiheng1999/FormulaDesk/releases/latest) · [Repository](https://github.com/hezhiheng1999/FormulaDesk) · [Actions](https://github.com/hezhiheng1999/FormulaDesk/actions)

## Run

**Windows floating window:** download `formuladesk-1.9.0-win-x64.zip` from the [latest release](https://github.com/hezhiheng1999/FormulaDesk/releases/latest), extract it completely to a writable folder, and double-click `FormulaDesk.exe`. Requires Windows 10/11 x64, .NET Framework 4.8 and an existing system WebView2 Runtime. The pin starts enabled. Copy, click the destination input and paste. The separate EXE attachment requires the files from the ZIP and cannot run alone. Runtime cache is stored in the adjacent `WebView2Data` folder.

**Browser edition:** extract `formuladesk-1.9.0-portable.zip` and open `index.html`. On Windows, `open-formuladesk.cmd` opens it with the default browser. No account, API key, package manager, or background server is required.

A prepared source ZIP also contains the generated HTML. When cloning the source repository, run `python build.py` using Python 3.10+. Build dependencies are vendored, so the normal build is offline. Node.js 20+ is required only for tests.

The interface is currently in Simplified Chinese. Browser behavior outside the tested environment is not certified; see [compatibility](docs/compatibility.md) and [testing](docs/testing.md).

## Use

1. Type in the formula field, use its mathematical keyboard, or choose a template.
2. Paste existing LaTeX into the source field when convenient.
3. Optionally add variable definitions, units, or a question.
4. Copy either raw LaTeX or the formula with context, then paste and inspect it in the destination application.

If automatic copying is unavailable, select **手动复制** (manual copy), press Ctrl/Command+C, and paste. The application does not read the clipboard to verify its contents. A successful browser API response is not a guarantee of what another application will paste.

The **恢复上次内容** control restores the formula and note after clearing the editor or loading an example. Copy important work before closing or refreshing the browser edition.

**文本渲染** (Text preview) displays Markdown and LaTeX together as you type. A formula such as `\frac{a}{b}` can render on its own line or within prose without delimiters. Select and copy the source before closing to keep it.

The library includes editable presets across 12 domains. The coherent-optics domain includes 42 individual relationships, with 30 presets in each other domain. **管理** lets you add formulas by typing, edit preset names/source/notes, rename domains, and reorder entries. Changes are applied together with **保存修改**. Windows stores the library beside the EXE as `FormulaDesk.library.json`. The browser uses origin-local storage. Both can import/export the same JSON backup. The **矩阵** button inserts 1–10 rows/columns and provides explicit row/column operations with deletion confirmation, undo/redo and full-content restoration.

## Windows shortcuts and formula restore

The Windows editor adapts to the display DPI. Ctrl+Alt+F shows or hides the editor. Launching it again from the same folder activates the existing editor for the current user and login session.

Closing the Windows window saves the original LaTeX to `FormulaDesk.last-formula.json` beside the EXE and restores it on the next launch. The plain-text file holds one formula state, including an empty editor. Copy any notes you want to keep before closing.

## Boundaries

- At most 10,000 JavaScript string units for a formula and separately for a note; explicit bracket/group depth and consecutive control-word chains are capped at 64. This is a resource guard, not a full TeX semantic analysis.
- Oversized, incomplete, or unknown source is retained. Previewing is paused rather than silently repairing and overwriting it.
- Formula links, HTML extension rendering, speech hooks, and remote resources are disabled.
- No AI integration, mathematical correctness checking, OCR, handwriting recognition, or full-document typesetting is provided.
- The destination controls whether LaTeX is rendered and how submitted data is processed.

## Develop

```text
node --test
python -m unittest discover -s tests -p "test_*.py"
python build.py
python checks/check_bundle.py
```

These checks need no third-party Python or Node packages. Packaging is a separate release step; follow [releasing](docs/releasing.md) when preparing a new version. The packager uses explicit file lists, excludes local receipts/caches, and writes SHA-256 sums. See [project status and architecture](docs/project-context.md), [development](docs/development.md), and [contributing](CONTRIBUTING.md) (in Chinese).

MIT licensed. Built on the pinned MathLive 0.111.1 release. Dependency and font notices are preserved in [THIRD-PARTY-NOTICES.txt](THIRD-PARTY-NOTICES.txt) and embedded in the standalone HTML.
