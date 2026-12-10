"use strict";

(() => {
  const core = window.FormulaDeskCore;
  const desktop = window.FormulaDeskDesktop;
  const byId = (id) => document.getElementById(id);
  const source = byId("latex-source");
  const note = byId("formula-note");
  const host = byId("mathfield-host");
  const previewState = byId("preview-state");
  const syntaxStatus = byId("syntax-status");
  const status = byId("copy-status");
  const keyboardContainer = byId("keyboard-container");
  const keyboardToggle = byId("keyboard-toggle");
  const keyboardLabel = byId("keyboard-label");
  const outputPanel = byId("output-panel");
  const promptButton = byId("copy-prompt");
  const latexButton = byId("copy-latex");
  const manualButton = byId("manual-copy-button");
  const clearButton = byId("clear");
  const restoreButton = byId("restore");
  const undoButton = byId("undo");
  const redoButton = byId("redo");
  const deleteSlotButton = byId("delete-slot");
  const newLineButton = byId("new-line");
  const deleteLineButton = byId("delete-line");
  const manualCopy = byId("manual-copy");
  const manualText = byId("manual-copy-text");
  const insertButtons = Array.from(document.querySelectorAll("[data-insert]"));
  let mf = null;
  let keyboard = null;
  let previewEditable = false;
  let copyPending = false;
  let revision = 0;
  let previous = null;
  let safeToLeave = true;
  let copiedNote = "";
  let manualRevision = -1;
  let manualIncludesNote = false;
  let sourceWarning = "";
  // A textarea exposes LF line endings. Keep imported CR/CRLF until that field is edited.
  let rawLatex = null;
  let rawNote = null;
  let matrixController = null;
  let emptyModel;
  const modelSources = new WeakMap();

  function message(text, type = "") {
    status.textContent = text;
    status.className = "copy-status" + (type ? " " + type : "");
  }

  if (!core) {
    previewState.textContent = "页面文件不完整，无法启动。请重新获取完整的 HTML 文件。";
    message("核心脚本未加载。", "error");
    return;
  }

  function snapshot() { return { latex: rawLatex ?? source.value, note: rawNote ?? note.value }; }

  function setLatex(latex) {
    source.value = latex;
    rawLatex = source.value === latex ? null : latex;
  }

  function setContents(value) {
    setLatex(value.latex);
    note.value = value.note;
    rawNote = note.value === value.note ? null : value.note;
  }

  function refreshSlotButton() {
    deleteSlotButton.disabled = !previewEditable || !mf?._mathfield?.model.selectionIsPlaceholder;
    const line = previewEditable && lineAtCursor();
    newLineButton.disabled = !line;
    deleteLineButton.disabled = !line || !(line.array?.rowCount > 1);
  }

  function refreshControls() {
    const { latex, note: description } = snapshot();
    const copyable = core.canCopy(latex, description);
    const allowed = copyable && !copyPending;
    promptButton.disabled = !allowed;
    latexButton.disabled = !allowed;
    manualButton.disabled = !copyable;
    clearButton.disabled = source.value === "" && note.value === "";
    restoreButton.disabled = previous === null;
    undoButton.disabled = !previewEditable || !mf || !mf.canUndo();
    redoButton.disabled = !previewEditable || !mf || !mf.canRedo();
    refreshSlotButton();
    insertButtons.forEach((button) => { button.disabled = !previewEditable; });
    keyboardToggle.disabled = !previewEditable || !keyboard;
    byId("source-count").textContent = latex.length + " / " + core.MAX_SOURCE_LENGTH;
    byId("source-count").classList.toggle("over-limit", latex.length > core.MAX_SOURCE_LENGTH);
    if (matrixController) matrixController.refresh();
  }

  function changed() {
    revision += 1;
    safeToLeave = source.value === "" && note.value === "";
    manualCopy.hidden = true;
    refreshControls();
  }

  function hidePreview(reason) {
    previewEditable = false;
    if (desktop) desktop.select("source");
    outputPanel.open = true;
    byId("source-panel").open = true;
    if (mf) { mf.hidden = true; mf.readOnly = true; }
    if (keyboard && keyboard.visible) keyboard.hide();
    keyboardContainer.hidden = true;
    keyboardToggle.setAttribute("aria-expanded", "false");
    keyboardLabel.textContent = "展开数学键盘";
    previewState.hidden = false;
    previewState.textContent = reason;
  }

  // Work on the parsed branches of the pinned MathLive model. A transparent
  // atom draws a real, selectable placeholder but serializes to the original
  // empty argument. Editing its body invalidates verbatimLatex in MathLive.
  // The same representation survives the editor's undo/redo snapshots.
  function showInputSlots(start, end) {
    const model = mf._mathfield.model;
    const emptyBranches = new Set();
    const inserted = model.atoms.slice(start + 1, end + 1);
    for (const atom of inserted) {
      if (atom.type !== "first" || !atom.isLastSibling || atom.mode !== "math") continue;
      const parent = atom.parent, branch = atom.parentBranch;
      if (!(branch === "subscript" || branch === "superscript" ||
          (parent.type === "genfrac" && (branch === "above" || branch === "below")) ||
          (parent.type === "surd" && (branch === "body" || branch === "above")))) continue;
      emptyBranches.add(parent.toJson()[branch]);
    }
    const lastOffset = model.lastOffset;
    if (emptyBranches.size) {
      const state = model.getState();
      // Leave the live atoms and earlier undo entries untouched.
      const slot = { type: "mord", skipBoundary: true, verbatimLatex: "", body: [{ type: "placeholder" }] };
      state.content = JSON.parse(JSON.stringify(state.content, (_key, item) => emptyBranches.has(item) ? [slot] : item));
      model.setState(state);
      end += model.lastOffset - lastOffset;
    }
    const firstSlot = model.atoms.slice(start + 1, end + 1).find((atom) => atom.type === "placeholder");
    if (firstSlot) {
      const offset = model.offsetOf(firstSlot);
      mf.selection = { ranges: [[offset - 1, offset]] };
    } else mf.position = end;
    return emptyBranches.size > 0;
  }

  function hasSlots() { return mf._mathfield.model.atoms.some((atom) => atom.type === "placeholder"); }

  const lineEnvironments = /^(?:lines|aligned|align|gathered|gather|multline|split|eqnarray)\*?$/;

  function lineAtCursor() {
    const model = mf._mathfield.model;
    let atom = model.at(Math.max(model.position, model.anchor));
    // The caret maps to the whole subexpression when it is inside a fraction.
    while (atom?.parent && atom.parent !== model.root && atom.parent.type !== "array") atom = atom.parent;
    const parent = atom?.parent;
    if (atom?.type === "array" && lineEnvironments.test(atom.environmentName)) {
      const row = atom.rowCount - 1, col = atom.colCount - 1;
      return { model, atom: atom.getCell(row, col).at(-1), array: atom, row, col };
    }
    if (parent?.type === "array" && lineEnvironments.test(parent.environmentName)) {
      const [row, col] = atom.parentBranch;
      return { model, atom, array: parent, row, col };
    }
    if (parent === model.root && parent.type === "root") return { model, atom };
    return null;
  }

  function rememberModelSource(latex) {
    const history = mf._mathfield.undoManager;
    const rendered = mf.getValue("latex");
    if (latex !== rendered && history.index >= 0) {
      modelSources.set(history.stack[history.index], { latex, rendered });
    }
  }

  function resetArrayRoot() {
    const model = mf._mathfield.model;
    if (model.root.type === "array") model.setState(emptyModel);
  }

  function finishLineEdit() {
    mf._mathfield.snapshot();
    fromVisual();
  }

  function insertLine() {
    const line = previewEditable && lineAtCursor();
    if (!line || mf.mode === "latex") return false;
    const { model, atom, array, row, col } = line;
    const engine = mf._mathfield;
    engine.flushInlineShortcutBuffer();
    engine.stopCoalescingUndo();
    if (!array) {
      const body = model.root.body;
      const split = body.indexOf(atom) + 1;
      const state = model.getState();
      state.content = {
        type: "array", environmentName: "gathered", isRoot: true,
        columns: [{ align: "c" }], minColumns: 1, minRows: 1,
        array: [[body.slice(1, split).map((item) => item.toJson())],
          [body.slice(split).map((item) => item.toJson())]],
        rowGaps: []
      };
      model.setState(state);
      mf.position = model.offsetOf(model.root.getCell(1, 0)[0]);
    } else {
      const cell = array.getCell(row, col);
      const split = cell.indexOf(atom) + 1;
      const rest = [cell.slice(split), ...array.rows[row].slice(col + 1).map((atoms) => atoms.slice(1))];
      array.addRowAfter(row);
      // MathLive's undo state keeps the array of row gaps by reference.
      array.rowGaps = array.rowGaps.slice();
      array.rowGaps.splice(row, 0, { dimension: 0 });
      array.setCell(row, col, cell.slice(1, split));
      rest.forEach((atoms, index) => {
        array.setCell(row + 1, col + index, atoms);
        if (index > 0) array.setCell(row, col + index, []);
      });
      const target = rest.some((atoms) => atoms.length) ? col : 0;
      mf.position = model.offsetOf(array.getCell(row + 1, target)[0]);
    }
    finishLineEdit();
    return true;
  }

  function deleteLine(emptyOnly) {
    const line = previewEditable && lineAtCursor();
    if (!line || !(line.array?.rowCount > 1) || mf.mode === "latex") return false;
    const { model, array, row, col } = line;
    if (emptyOnly && ((!model.selectionIsCollapsed && !model.selectionIsPlaceholder) ||
        !array.rows[row].every((cell) => cell.every((atom) => ["first", "placeholder"].includes(atom.type))))) return false;
    mf._mathfield.stopCoalescingUndo();
    array.rowGaps = array.rowGaps.slice();
    array.rowGaps.splice(Math.min(row, array.rowCount - 2), 1);
    array.removeRow(row);
    const target = row > 0 ? array.getCell(row - 1, col).at(-1) : array.getCell(0, col)[0];
    mf.position = model.offsetOf(target);
    finishLineEdit();
    return true;
  }

  function deleteSelectedSlot() {
    const engine = mf._mathfield, model = engine.model;
    if (!previewEditable || !model.selectionIsPlaceholder) return false;
    engine.stopCoalescingUndo();
    let slot = model.at(Math.max(model.anchor, model.position));
    if (slot.parent.type === "mord" && slot.parent.skipBoundary && slot.parent.verbatimLatex === "") slot = slot.parent;
    const parent = slot.parent, branch = slot.parentBranch;
    let caret = slot.leftSibling;
    if (parent.branch(branch).length === 2 && (branch === "subscript" || branch === "superscript" ||
        (parent.type === "surd" && branch === "above"))) {
      if (parent.type === "subsup" && parent.branches.length === 1) {
        caret = parent.leftSibling;
        parent.parent.removeChild(parent);
      } else {
        parent.removeBranch(branch);
        caret = parent;
      }
    } else parent.removeChild(slot);
    mf.position = model.offsetOf(caret);
    engine.snapshot();
    fromVisual();
    return true;
  }

  const slotHint = "方框可输入或再插入模板。Tab 切换空位，选中后可点“删除空位”。";

  function latexForPreview(latex) {
    const inferred = core.multilineLatex(latex);
    // A physical newline can also break a TeX command across source lines.
    // Keep the original layout if the inferred rows do not parse.
    if (inferred !== latex && !window.MathLive.validateLatex(inferred).length) return inferred;
    return latex;
  }

  function renderSource() {
    const { latex, note: description } = snapshot();
    const analysis = core.analyzeSource(latex);
    let warning = analysis.message;
    if (description.length > core.MAX_NOTE_LENGTH) {
      warning += (warning ? " " : "") + "说明超过 10000 字符，请缩短后再复制。";
    }
    if (!analysis.preview) {
      hidePreview("预览已暂停。原文保留在 LaTeX 源码区。");
    } else if (!mf) {
      hidePreview("排版组件未加载。仍可在下方源码区编辑并复制 LaTeX。");
      warning = "排版组件不可用。请重新打开完整 HTML；当前输入会保留。";
    } else {
      try {
        const display = latexForPreview(latex);
        const errors = window.MathLive.validateLatex(display);
        if (errors.length) {
          hidePreview("源码待补全或包含未识别指令，请在源码区继续编辑。");
          warning = "原始 LaTeX 尚未被完整识别，已保留原文。复制前请检查。";
        } else {
          resetArrayRoot();
          mf.setValue(display, { silenceNotifications: true });
          if (showInputSlots(0, mf.lastOffset)) mf._mathfield.snapshot("set-value");
          rememberModelSource(latex);
          mf.hidden = false;
          mf.readOnly = false;
          previewState.hidden = true;
          previewEditable = true;
          if (hasSlots()) warning = slotHint;
        }
      } catch (error) {
        hidePreview("无法排版这段源码，原文仍然保留。");
        warning = "排版失败（" + error.name + "）。请修改源码；也可以复制原文。";
        console.error("FormulaDesk renderer failed:", error.name);
      }
    }
    sourceWarning = warning;
    syntaxStatus.textContent = warning;
    refreshControls();
  }

  function editedSource() {
    rawLatex = null;
    const normalized = core.normalizeSource(source.value);
    if (normalized !== source.value) source.value = normalized;
    changed();
    renderSource();
    message("源码已保留。请检查预览和提示后再复制。");
  }

  function replaceContents(value, reason) {
    if (source.value !== "" || note.value !== "") previous = snapshot();
    setContents(value);
    changed();
    renderSource();
    message(reason + (previous ? " 可点“恢复上次内容”撤销这次替换。" : ""));
  }

  function fromVisual() {
    const rendered = mf.getValue("latex");
    const history = mf._mathfield.undoManager;
    const original = modelSources.get(history.stack[history.index]);
    const latex = original?.rendered === rendered ? original.latex : rendered;
    if (latex !== snapshot().latex) { setLatex(latex); changed(); }
    const analysis = core.analyzeSource(latex);
    if (!analysis.preview) hidePreview("公式超出预览范围，原文保留在源码区。");
    sourceWarning = analysis.message || (hasSlots() ? slotHint : "");
    syntaxStatus.textContent = sourceWarning;
    refreshControls();
    message("已同步。检查公式后即可复制。");
  }

  function selectManual(text, capturedRevision, includeNote) {
    manualText.value = text;
    manualRevision = capturedRevision;
    manualIncludesNote = includeNote;
    manualCopy.hidden = false;
    if (desktop) desktop.select("source");
    manualText.focus();
    manualText.select();
  }

  function payload(includeNote) {
    const { latex, note: description } = snapshot();
    return core.buildPayload(latex, description, includeNote, previewEditable ? latexForPreview(latex) : latex);
  }

  function manual() {
    if (manualButton.disabled) return;
    selectManual(payload(true), revision, true);
    message("内容已选中，请按 Ctrl+C，随后在目标输入框粘贴检查。");
  }

  async function copy(includeNote) {
    if (copyPending || promptButton.disabled) return;
    const text = payload(includeNote);
    const capturedRevision = revision;
    const coversCurrentWork = includeNote || note.value.trim() === "";
    copyPending = true;
    refreshControls();
    message("正在请求浏览器复制；也可以使用“手动复制”。");
    try {
      if (!navigator.clipboard || !navigator.clipboard.writeText) {
        throw new DOMException("Clipboard API unavailable", "NotSupportedError");
      }
      await navigator.clipboard.writeText(text);
      if (capturedRevision === revision) {
        safeToLeave ||= coversCurrentWork;
        if (desktop && includeNote) copiedNote = snapshot().note;
        message("已完成复制请求，请粘贴检查。若未粘贴出内容，请使用“手动复制”。", "success");
      } else {
        message("已复制点击时的内容；当前输入已更改，请按需要重新复制。");
      }
    } catch (error) {
      selectManual(text, capturedRevision, coversCurrentWork);
      message("自动复制失败（" + error.name + "）。已选中点击时的内容，请按 Ctrl+C。", "error");
      if (!(error instanceof DOMException)) console.error("FormulaDesk clipboard failed:", error);
    } finally {
      copyPending = false;
      refreshControls();
    }
  }

  try {
    if (typeof MathfieldElement !== "undefined") {
      MathfieldElement.fontsDirectory = null;
      MathfieldElement.soundsDirectory = null;
      MathfieldElement.computeEngine = null;
      MathfieldElement.openUrl = () => {};
      MathfieldElement.speakHook = () => {};
      MathfieldElement.readAloudHook = () => {};
      MathfieldElement.locale = "zh-cn";
      // The default U+25A2 falls back to the system font. Its ink can reach
      // through a radical's overbar in the cramped style used by fractions.
      // Reuse the bundled AMS square in MathLive's roman font, with room for
      // the bar. The Unicode range leaves other glyphs on their original face.
      const amsFont = Array.from(byId("mathlive-fonts").sheet.cssRules)
        .find((rule) => rule.type === CSSRule.FONT_FACE_RULE && rule.style.fontFamily === "KaTeX_AMS");
      const placeholderFont = new FontFace("KaTeX_Main", amsFont.style.getPropertyValue("src"), {
        unicodeRange: "U+25A1", sizeAdjust: "85%"
      });
      document.fonts.add(placeholderFont);
      placeholderFont.load().catch((error) => console.warn("FormulaDesk placeholder font failed:", error.name));
      mf = new MathfieldElement();
      mf.placeholderSymbol = "□";
      mf.id = "formula";
      mf.setAttribute("aria-label", "公式编辑区");
      mf.setAttribute("placeholder", "在这里写公式");
      mf.mathVirtualKeyboardPolicy = "manual";
      mf.smartFence = true;
      mf.smartMode = false;
      host.insertBefore(mf, previewState);
      emptyModel = mf._mathfield.model.getState();
      mf.inlineShortcuts = { ...mf.inlineShortcuts, sqrt: "\\sqrt{#0}" };
      mf.onExport = (_field, latex) => latex;
      // Use a local keyboard even when this page is opened in a same-origin
      // preview frame; the default iframe proxy cannot accept a container.
      keyboard = window.MathLive.initVirtualKeyboardInCurrentBrowsingContext();
      keyboard.container = keyboardContainer;
      keyboard.layouts = ["numeric", "symbols", "alphabetic", "greek"];
      // The pinned power keys have an extra closing brace. Its editable
      // exponent also repeats the selection (#0) instead of opening a slot.
      const powerTemplates = { "#@^2}": "#@^2", "#@^{#0}}": "#@^{#?}", "#@^{\\prime}}": "#@^{\\prime}" };
      function readableKeycap(keycap) {
        if (typeof keycap === "string") {
          if (!/#[@0?]/.test(keycap)) return keycap;
          keycap = { latex: keycap };
        }
        const result = { ...keycap };
        if (Object.hasOwn(powerTemplates, result.latex)) result.latex = powerTemplates[result.latex];
        const latex = result.latex || result.insert;
        if (!keycap.label && typeof latex === "string" && /#[@0?]/.test(latex)) {
          const argument = latex.includes("#@") ? (/[\^_]/.test(latex) ? "n" : "y") : "x";
          const display = latex.replace(/#@/g, "{x}").replace(/#(?:0|\?)/g, "{" + argument + "}");
          result.label = window.MathLive.convertLatexToMarkup(display);
        }
        if (keycap.shift) result.shift = readableKeycap(keycap.shift);
        if (Array.isArray(keycap.variants)) result.variants = keycap.variants.map(readableKeycap);
        return result;
      }
      // Keep readable keycaps and expose missing alternative menus, preserving
      // insertion templates, selection markers and MathLive's Greek names.
      keyboard.layouts = keyboard.normalizedLayouts.map((layout, index) => ({
        ...layout,
        displayShiftedKeycaps: true,
        displayEditToolbar: !desktop,
        layers: layout.layers.map((layer) => ({
          ...layer,
          rows: layer.rows.map((row) => row.map((keycap) => {
            const cap = index === 3 ? { ...keycap } : readableKeycap(keycap);
            if (index === 3) {
              cap.class = (cap.class ? cap.class + " " : "") + "greek-keycap";
              return cap;
            }
            if (index === 2 && ["5", "6", "8", "9", "0"].includes(cap.label)) {
              cap.class = (cap.class ? cap.class + " " : "") + "hide-shift";
            }
            // A visible Shift preview should also be selectable by long press.
            // Preserve existing families; supply a pair only when none exists.
            if (cap.shift && !/(^|\s)hide-shift(\s|$)/.test(cap.class || "")) {
              if (!cap.variants) {
                const base = { ...cap };
                delete base.shift;
                cap.variants = [base, cap.shift];
              }
              cap.stickyVariantPanel = false;
            }
            return cap;
          })),
        })),
      }));
      function syncKeyboard() {
        keyboardContainer.hidden = !keyboard.visible;
        keyboardToggle.setAttribute("aria-expanded", String(keyboard.visible));
        keyboardLabel.textContent = keyboard.visible ? "收起数学键盘" : "展开数学键盘";
        keyboardToggle.title = keyboardLabel.textContent;
        // MathLive bottom-aligns the plate. Measure it after layout to include the toolbar and gaps.
        keyboardContainer.style.height = keyboard.visible ? Math.ceil(keyboard.boundingRect.height) + 1 + "px" : "0px";
      }
      keyboard.addEventListener("virtual-keyboard-toggle", syncKeyboard);
      keyboard.addEventListener("geometrychange", syncKeyboard);
      keyboard.addEventListener("math-virtual-keyboard-command", () => {
        // MathLive 0.111.1 disconnects on blur and reconnects after deferred
        // focus. Bind this field before the keyboard delivers the command.
        if (previewEditable && keyboard.visible) mf._mathfield.connectToVirtualKeyboard();
      });
      mf.addEventListener("input", fromVisual);
      // 0.111.1 records a printable key over a selected placeholder as a
      // deletion followed by an insertion. A single undo should restore the
      // selected slot, including the exact source of a pasted expression.
      let slotKeyEdit = null;
      mf.addEventListener("undo-state-change", ({ detail }) => {
        if (detail.type === "snapshot") {
          const history = mf._mathfield.undoManager;
          if (slotKeyEdit && history.lastOp === "delete") slotKeyEdit.deleted = history.stack[history.index];
          else if (slotKeyEdit?.deleted && history.stack[history.index - 1] === slotKeyEdit.deleted) {
            history.stack.splice(history.index - 1, 1);
            history.index -= 1;
            slotKeyEdit = null;
          }
          // For these built-in deletes MathLive snapshots before changing
          // content. Keep the now-empty row when undoing a later row removal.
          if (/^delete(?:Backward|Forward)$/.test(history.lastOp) && lineAtCursor()?.array) {
            const index = history.index;
            const entry = history.stack[index];
            queueMicrotask(() => {
              if (history.index === index && history.stack[index] === entry) history.stack[index] = history.model.getState();
            });
          }
        }
        refreshControls();
      });
      mf.addEventListener("selection-change", refreshSlotButton);
      mf.addEventListener("keyup", () => { slotKeyEdit = null; });
      mf.addEventListener("keydown", (event) => {
        slotKeyEdit = null;
        if (event.ctrlKey || event.altKey || event.metaKey || event.isComposing) return;
        if (event.key.length === 1 && mf._mathfield.model.selectionIsPlaceholder) slotKeyEdit = {};
        if ((event.key === "Enter" && insertLine()) ||
            ((event.key === "Backspace" || event.key === "Delete") && (deleteLine(true) || deleteSelectedSlot()))) {
          event.preventDefault();
          event.stopPropagation();
          return;
        }
        if (event.key !== "Tab" || hasSlots()) return;
        event.preventDefault();
        event.stopPropagation();
        // MathLive's default Tab can remain inside a completed expression.
        // With no placeholders, continue through the visible DOM controls.
        if (event.shiftKey) insertButtons[insertButtons.length - 1].focus();
        else if (!restoreButton.disabled) restoreButton.focus();
        else if (!promptButton.disabled) promptButton.focus();
        else keyboardToggle.focus();
      }, { capture: true });
      mf.addEventListener("beforeinput", (event) => {
        if ((event.inputType === "insertLineBreak" && insertLine()) ||
            (["deleteContentBackward", "deleteContentForward"].includes(event.inputType) &&
              (deleteLine(true) || deleteSelectedSlot()))) {
          event.preventDefault();
          return;
        }
        if (String(event.inputType).startsWith("insert") && source.value.length >= core.MAX_SOURCE_LENGTH) {
          event.preventDefault();
          message("已达到公式长度上限。请先缩短内容。", "error");
        }
      });
      mf.addEventListener("paste", (event) => {
        const raw = event.clipboardData && event.clipboardData.getData("text/plain");
        if (!raw) return;
        const normalized = core.normalizeSource(raw);
        const entireField = mf.selection.ranges.length === 1 && Math.min(...mf.selection.ranges[0]) === 0 &&
          Math.max(...mf.selection.ranges[0]) === mf.lastOffset;
        const analysis = core.analyzeSource(normalized);
        function inlineDisplay(display) {
          if (entireField) return display;
          // Root-only TeX environments would replace the entire MathLive model
          // even at a collapsed caret. Their inline forms can be inserted safely.
          return display.replace(/\\(begin|end)\s*\{(align|gather|multline|eqnarray)\*?\}/g,
            (_token, command, name) => "\\" + command + "{" +
              (name === "align" || name === "eqnarray" ? "aligned" : "gathered") + "}")
            .replace(/^\s*\\displaylines\s*\{([\s\S]*)\}\s*$/, "\\begin{gathered}$1\\end{gathered}");
        }
        let display = normalized;
        let unsupported = false;
        if (analysis.preview) {
          try {
            display = inlineDisplay(latexForPreview(normalized));
            unsupported = window.MathLive.validateLatex(display).length > 0;
          } catch (error) {
            unsupported = true;
            console.warn("FormulaDesk paste parser failed; preserving source:", error.name);
          }
        }
        if (!analysis.preview || !analysis.valid || unsupported || (!entireField && source.value.length + normalized.length > core.MAX_SOURCE_LENGTH)) {
          event.preventDefault();
          event.stopPropagation();
          replaceContents({ latex: normalized, note: snapshot().note }, "粘贴内容已完整保留到源码区。");
          if (desktop) desktop.select("source");
          outputPanel.open = true;
          byId("source-panel").open = true;
          source.focus();
        } else if (display !== raw || /\\|[\^_]\s*\{/.test(raw) ||
            (entireField && mf._mathfield.model.root.type === "array")) {
          event.preventDefault();
          event.stopPropagation();
          const engine = mf._mathfield;
          const model = engine.model;
          engine.stopCoalescingUndo();
          engine.stopRecording();
          try {
            const before = !entireField && model.getState();
            const insert = (latex) => mf.insert(latex, {
              insertionMode: "replaceSelection", selectionMode: "item", format: "latex", silenceNotifications: true
            });
            if (entireField) resetArrayRoot();
            const root = model.root;
            insert(display);
            // MathLive promotes some pasted display environments to the
            // root even at a caret. Insert a TeX group in that case so the
            // surrounding formula and the original selection are preserved.
            if (before && model.root !== root) {
              model.setState(before);
              const restoredRoot = model.root;
              const grouped = "{\n" + display + "\n}";
              const canGroup = window.MathLive.validateLatex(grouped).length === 0;
              if (canGroup) insert(grouped);
              if (!canGroup || model.root !== restoredRoot) {
                model.setState(before);
                message("该公式环境无法插入现有公式。可全选后粘贴，或在源码区编辑。", "error");
                return;
              }
            }
            const [a, b] = mf.selection.ranges[0];
            if (entireField) showInputSlots(0, mf.lastOffset);
            else showInputSlots(Math.min(a, b), Math.max(a, b));
          } finally { engine.startRecording(); }
          engine.snapshot();
          if (entireField) rememberModelSource(normalized);
          fromVisual();
        }
      }, { capture: true });
    }
  } catch (error) {
    if (mf) mf.remove();
    mf = null;
    keyboard = null;
    console.error("FormulaDesk initialization failed:", error.name, error.message);
  }

  keyboardToggle.addEventListener("click", () => {
    if (!keyboard || !previewEditable) return;
    if (keyboard.visible) keyboard.hide();
    else { keyboardContainer.hidden = false; mf.focus(); keyboard.show(); }
  });
  source.addEventListener("input", editedSource);
  note.addEventListener("input", () => {
    rawNote = null;
    changed();
    syntaxStatus.textContent = sourceWarning + (note.value.length > core.MAX_NOTE_LENGTH ? " 说明超过 10000 字符，请缩短后再复制。" : "");
    message("说明已更改，请重新复制所需内容。");
  });

  insertButtons.forEach((button) => {
    button.addEventListener("pointerdown", (event) => { if (event.button === 0) event.preventDefault(); });
    button.addEventListener("click", () => {
      if (!previewEditable || !mf) return;
      mf.focus();
      mf._mathfield.stopCoalescingUndo();
      mf.insert(button.dataset.insert, { insertionMode: "replaceSelection", selectionMode: "placeholder" });
      fromVisual();
    });
  });
  for (const button of [newLineButton, deleteLineButton, deleteSlotButton, undoButton, redoButton, clearButton]) {
    button.addEventListener("pointerdown", (event) => { if (event.button === 0) event.preventDefault(); });
  }
  deleteSlotButton.addEventListener("click", () => { if (deleteSelectedSlot()) mf.focus(); });
  newLineButton.addEventListener("click", () => { if (insertLine()) mf.focus(); });
  deleteLineButton.addEventListener("click", () => { if (deleteLine(false)) mf.focus(); });
  const library = window.FormulaDeskLibraryUI.init({ snapshot, load(example) {
    replaceContents(example, "已载入“" + example.title + "”。");
    if (previewEditable && mf) mf.focus();
  } });
  matrixController = window.FormulaDeskMatrix.init({ mf, canEdit: () => previewEditable && Boolean(mf),
    snapshot: () => ({ ...snapshot(), revision }), remember(value) { previous = { latex: value.latex, note: value.note }; }, sync: fromVisual });
  undoButton.addEventListener("click", () => { mf.executeCommand("undo"); fromVisual(); mf.focus(); });
  redoButton.addEventListener("click", () => { mf.executeCommand("redo"); fromVisual(); mf.focus(); });
  clearButton.addEventListener("click", () => {
    replaceContents({ latex: "", note: "" }, "已清空。");
    // Release the disabled button before MathLive starts its deferred focus;
    // a later browser blur would otherwise cancel that focus request.
    clearButton.blur();
    if (previewEditable && mf) {
      // After panel navigation MathLive can still report focus while the DOM focus is on a button.
      HTMLElement.prototype.focus.call(mf);
      mf.focus();
    }
  });
  restoreButton.addEventListener("click", () => {
    if (!previous) return;
    const value = previous;
    previous = null;
    setContents(value);
    changed();
    renderSource();
    message("已恢复替换前的公式和说明。");
  });
  promptButton.addEventListener("click", () => { void copy(true); });
  latexButton.addEventListener("click", () => { void copy(false); });
  manualButton.addEventListener("click", manual);
  manualText.addEventListener("copy", () => {
    if (manualRevision === revision && manualIncludesNote && manualText.selectionStart === 0 && manualText.selectionEnd === manualText.value.length && manualText.value.length > 0) {
      safeToLeave = true;
      if (desktop) copiedNote = snapshot().note;
    }
    message("已触发手动复制，请在目标输入框粘贴检查。", "success");
  });
  document.addEventListener("keydown", (event) => {
    if ((event.ctrlKey || event.metaKey) && event.key === "Enter" && !event.isComposing) {
      event.preventDefault();
      if (!promptButton.disabled) void copy(true);
    }
  });
  window.addEventListener("beforeunload", (event) => {
    if (!desktop && !safeToLeave && (source.value !== "" || note.value !== "")) {
      event.preventDefault();
      event.returnValue = "";
    }
  });

  function startEditor() {
    source.disabled = false;
    renderSource();
    message("先编辑公式，再复制。");
    if (desktop && keyboard && previewEditable) {
      keyboardContainer.hidden = false;
      mf.focus();
      keyboard.show();
    }
  }

  if (!desktop) { startEditor(); return; }

  const workspace = document.querySelector(".workspace");
  const bridge = window.chrome.webview;
  workspace.inert = true;
  bridge.addEventListener("message", function restoreFormula({ data }) {
    if (data?.type !== "last-formula-result") return;
    bridge.removeEventListener("message", restoreFormula);
    if (typeof data.latexJson === "string") setLatex(JSON.parse(data.latexJson));
    workspace.inert = false;
    startEditor();
    window.FormulaDeskClose = Object.freeze({ capture() {
      const { latex, note: description } = snapshot();
      return {
        latexJson: JSON.stringify(latex),
        noteDirty: description !== "" && description !== copiedNote,
        libraryDirty: library.dirty(),
      };
    } });
  });
  bridge.postMessage({ type: "last-formula-load" });
})();

