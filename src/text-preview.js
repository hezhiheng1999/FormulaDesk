"use strict";

(function (root) {
  const core = typeof module !== "undefined" && module.exports ? require("./core.js") : root.FormulaDeskCore;
  const fenceStart = /^ {0,3}(\x60{3,}|~{3,})/;
  const heading = /^ {0,3}(#{1,6})[ \t]+(.+)$/;
  const listItem = /^ {0,3}(?:[-+*]|(\d{1,9})[.)])[ \t]+(.+)$/;
  const environmentStart = /^\\begin\s*\{([A-Za-z]+\*?)\}/;
  const wrappers = [["$$", "$$"], ["\\[", "\\]"], ["\\(", "\\)"], ["$", "$"]];
  const environmentControl = /\\(begin|end)[ \t]*\{([A-Za-z]+\*?)\}/;
  const mathScopeTokens = new RegExp(environmentControl.source + "|" +
    /\\(left|right)(?![A-Za-z])|\\[A-Za-z]+|\\[^\r\n]|%[^\r\n]*|[{}]/.source, "g");
  const markdownSpace = /\\\\[,!:;](?=[ \t]*(?:\\[A-Za-z]|d[A-Za-z](?![A-Za-z0-9_])))/;
  const normalizableLatex = new RegExp(markdownSpace.source + "|" + /\\[A-Za-z]+|\\[^A-Za-z]|[{}，]/.source, "g");
  const inlineLatexTokens = new RegExp([
    environmentControl.source,
    /\\(left|right)(?![A-Za-z])[ \t]*(?:\\[A-Za-z]+|\\[^\r\n]|[()[\]|.<>])/.source,
    markdownSpace.source,
    /\\(?:[A-Za-z]+|[_^{}|,!%$])|\d+(?:\.\d+)?|[A-Za-z]+|[ \t]+|[^\r\n]/.source,
  ].join("|"), "y");
  const adjoiningMath = /(?<![A-Za-z0-9_\\])(?:[A-Za-z]|\d+(?:\.\d+)?)(?:\\?[_^](?:\{[^{}\r\n]+\}|[A-Za-z0-9]))*(?:[ \t]*[=+*/<>-][ \t]*)?$/;
  const bracketCommands = new Map([["\\lvert", "\\rvert"], ["\\lVert", "\\rVert"], ["\\langle", "\\rangle"]]);
  const unaryMathCommand = /^\\(?:sin|cos|tan|cot|arcsin|arccos|arctan|sinh|cosh|tanh|log|ln|exp|sqrt|mathbb|mathbf|mathcal|mathfrak|mathit|mathrm|mathsf|mathtt|hat|bar|vec)$/;
  const parenthesizedMath = /(?<!\\)(?<mathSlash>\\{1,2})\((?<math>.+?)(?<!\\)\k<mathSlash>\)/;

  const inlineLiteral = [
    /<(?:\/?[A-Za-z]|!)[^<>\r\n]*>/.source,
    /!?\[[^\]\r\n]*\]\([^\r\n)]*\)/.source,
    /(?:\b[A-Za-z]:[\\/]|(?:https?|file):\/\/)[^\s，。；、？！]+/.source,
  ].join("|");
  const inlineProtected = [
    /(?<code>\x60+)(?<codeText>[^\n]*?)\k<code>(?!\x60)/.source,
    "(?<literal>" + inlineLiteral + ")",
    parenthesizedMath.source,
    /(?<![\\$])\$(?![\s$])(?<dollarMath>(?:\\[^\r\n]|[^\\$\r\n])+?)(?<!\s)\$(?![\d$])/.source,
  ];
  const inlineEmphasis = [
    /(?<!\\)(?<strong>\*\*|(?<![\p{L}\p{N}])__)(?<strongText>\S.*?)(?<=\S)(?<!\\)\k<strong>/.source,
    /(?<!\\)(?<em>\*|(?<![\p{L}\p{N}])_)(?<emText>\S.*?)(?<=\S)(?<!\\)\k<em>/.source,
  ];
  const inlineBare = [
    /(?<!\\)(?<bare>\\[A-Za-z]+)/.source,
    /(?<![A-Za-z0-9_\\])(?<variable>(?:[+-]?\d+(?:\.\d+)?)?[A-Za-z])(?=\\?[_^](?:\{|[A-Za-z0-9](?![A-Za-z0-9_]))|(?:\([A-Za-z0-9.,+\- \t]+\))?[ \t]*=(?=[ \t]*[-+]?(?:\d|[A-Za-z](?![A-Za-z])|\\)))/.source,
  ];

  function normalizeBareLatex(source) {
    let depth = 0;
    let textDepth = 0;
    let startsText = false;
    const hasEnvironment = /\\begin\s*\{/.test(source);
    return source.replace(normalizableLatex, (token, offset) => {
      if (token === "{") {
        depth += 1;
        if (startsText) textDepth = depth;
        startsText = false;
      } else if (token === "}") {
        if (depth === textDepth) textDepth = 0;
        depth = Math.max(0, depth - 1);
      } else if (!textDepth) {
        // Transcribe Markdown escapes and equation-separating commas for typesetting only.
        if (/^\\[_^]$/.test(token) && /[A-Za-z0-9)}\]]/.test(source[offset - 1] ?? "") &&
            /^(?:\{|[A-Za-z0-9](?![A-Za-z0-9_]))/.test(source.slice(offset + token.length))) return token[1];
        if (!hasEnvironment && token.length === 3 && token.startsWith("\\\\")) return token.slice(1);
        if (token === "，") return ",";
        startsText = /^\\(?:text[A-Za-z]*|mbox|operatorname)$/.test(token) &&
          /^\s*\{/.test(source.slice(offset + token.length));
      }
      return token;
    });
  }

  function bareFormula(line) {
    if (/^[A-Za-z]:\\/.test(line)) return false;
    if (/\\[A-Za-z]+/.test(line)) {
      // Keep a boundary at control words so A\mid B does not look like two prose words.
      const residue = line.replace(/\\[A-Za-z]+|\\[^A-Za-z]|%.*|\{[^{}]*\}/g, token => token.startsWith("%") ? "" : "|");
      return /^[A-Za-z0-9{}()[\]^_.'′″,;:+\-*/=<>|&\s]*$/.test(residue) &&
        !/[A-Za-z]{3,}|\b(?:[A-Za-z]{2,}\s+[A-Za-z]+|[A-Za-z]+\s+[A-Za-z]{2,})\b|[.!?]$/.test(residue.trim());
    }
    const shortExpression = /^[A-Za-z0-9.'′″()[\]{}^_+\-*/=<> \t]+$/.test(line) &&
      !/[A-Za-z]{3,}|\b[A-Za-z]+\s+[A-Za-z]+\b/.test(line);
    return shortExpression && (/[A-Za-z0-9'′″)\]}]\s*[=+\-*/^<>]\s*[A-Za-z0-9([{]/.test(line) ||
      /^[A-Za-z]_(?:[A-Za-z0-9]|\{[^{}]*\})$/.test(line));
  }

  function advanceMathScopes(text, closers) {
    for (const [token, environment, name, fence] of text.matchAll(mathScopeTokens)) {
      if (environment === "begin") closers.push("\\end{" + name + "}");
      else if (environment === "end") {
        if (closers.pop() !== "\\end{" + name + "}") return false;
      } else if (fence === "left") closers.push("\\right");
      else if (fence === "right") {
        if (closers.pop() !== "\\right") return false;
      } else if (token === "{") closers.push("}");
      else if (token === "}" && closers.pop() !== "}") return false;
      if (closers.length > core.MAX_NESTING) return false;
    }
    return true;
  }

  function scopedMathEnd(lines, index, environment) {
    const closers = [];
    for (let i = index; i < lines.length; i += 1) {
      const line = lines[i];
      if (i > index && (fenceStart.test(line) || heading.test(line) ||
          (!environment && (!line.trim() || listItem.test(line))))) break;
      if (!advanceMathScopes(line, closers)) break;
      if (!closers.length) return i;
    }
    return -1;
  }

  function mathBlock(lines, index) {
    const line = lines[index].trim();
    if (line.startsWith("\\\\(")) {
      const match = line.match(parenthesizedMath);
      return match?.[0] === line ? { end: index, text: lines[index], latex: match.groups.math } : null;
    }
    if (environmentStart.test(line)) {
      const end = scopedMathEnd(lines, index, true);
      if (end < 0) return { end: index, text: lines[index], latex: "" };
      if (!/\\end[ \t]*\{[A-Za-z]+\*?\}\s*(?:%.*)?$/.test(lines[end])) return null;
      const text = lines.slice(index, end + 1).join("\n");
      return { end, text, latex: text.trim() };
    }
    for (const [open, close] of wrappers) {
      if (!line.startsWith(open)) continue;
      const display = open === "$$" || open === "\\[";
      let content = line.slice(open.length);
      let end = index;
      if (display && !content.endsWith(close)) {
        for (let next = index + 1; next < lines.length; next += 1) {
          if (fenceStart.test(lines[next]) || heading.test(lines[next])) break;
          if (lines[next].trimEnd().endsWith(close)) {
            content += "\n" + lines.slice(index + 1, next + 1).join("\n").trimEnd();
            end = next;
            break;
          }
        }
      }
      if (!content.endsWith(close) && !display) return null;
      const text = lines.slice(index, end + 1).join("\n");
      const latex = core.normalizeSource(text.trim());
      if (!display && latex === text.trim()) return null;
      return { end, text, latex: latex === text.trim() ? "" : latex };
    }
    if (/^(\*\*|__|\*|_)\S.*?\1(?![*_])/.test(line)) return null;
    const latex = normalizeBareLatex(line);
    if (!bareFormula(latex)) return null;
    const end = /\\[A-Za-z]+/.test(latex) ? scopedMathEnd(lines, index, false) : index;
    if (end <= index) {
      const unclosedInlineGroup = end === index && /^\\[A-Za-z]+/.test(latex) && inlineLatexRange(latex, 0).incomplete;
      const missingArgument = /^\\(?:[dtc]?frac|binom|sqrt)$/.test(latex);
      return { end: index, text: lines[index], latex: unclosedInlineGroup || missingArgument ? "" : latex };
    }
    const text = lines.slice(index, end + 1).join("\n");
    return { end, text, latex: normalizeBareLatex(text.trim()) };
  }

  function listMath(body) {
    const whole = mathBlock([body], 0);
    if (whole?.latex) return { text: body, latex: whole.latex, suffix: "" };
    // A comma or semicolon followed by prose can end the math. A separator
    // inside a TeX argument must leave the entire argument in the equation.
    const separators = /(?<!\\)[,;，；。][ \t]*(?=\p{Script=Han}|[a-z]{3,}[ \t]+[a-z]{2,})/giu;
    for (const separator of body.matchAll(separators)) {
      const text = body.slice(0, separator.index);
      const math = mathBlock([text], 0);
      const closers = [];
      if (math?.latex && advanceMathScopes(math.latex, closers) && !closers.length) {
        return { text, latex: math.latex, suffix: body.slice(separator.index) };
      }
    }
    return whole ? { text: body, latex: whole.latex, suffix: "" } : null;
  }

  function parseListItem(text, line) {
    const ending = text.match(/[，。；？！]+[ \t]*$/)?.[0] ?? "";
    const body = text.slice(0, text.length - ending.length);
    let prefix = "";
    let math = listMath(body);
    if (!math) {
      prefix = body.match(/^[^\\`$:：]+[:：][ \t]*/)?.[0] ?? "";
      if (prefix) math = listMath(body.slice(prefix.length));
    }
    if (!math) return { text, line };
    return { ...math, prefix, suffix: math.suffix + ending, line };
  }

  function parse(source) {
    const lines = source.split(/\r\n?|\n/);
    const blocks = [];
    let paragraph = [];
    function flushParagraph() {
      if (paragraph.length) blocks.push({ type: "paragraph", text: paragraph.join("\n") });
      paragraph = [];
    }
    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i];
      if (!line.trim()) { flushParagraph(); continue; }
      const fence = line.match(fenceStart);
      const title = line.match(heading);
      const item = line.match(listItem);
      if (fence) {
        flushParagraph();
        const marker = fence[1];
        const close = new RegExp("^ {0,3}" + marker[0] + "{" + marker.length + ",}[ \\t]*$");
        const code = [];
        while (++i < lines.length && !close.test(lines[i])) code.push(lines[i]);
        blocks.push({ type: "code", text: code.join("\n") });
      } else if (title) {
        flushParagraph();
        blocks.push({ type: "heading", level: title[1].length, text: title[2].trim().replace(/[ \t]+#+$/, "") });
      } else if (item) {
        flushParagraph();
        const list = { type: "list", start: item[1] === undefined ? null : Number(item[1]), items: [parseListItem(item[2], i + 1)] };
        let next;
        while ((next = lines[i + 1]?.match(listItem)) && (next[1] === undefined) === (list.start === null)) {
          i += 1;
          list.items.push(parseListItem(next[2], i + 1));
        }
        blocks.push(list);
      } else if (!paragraph.length && /^(?: {4}|\t)/.test(line)) {
        const code = [line.replace(/^(?: {4}|\t)/, "")];
        while (/^(?: {4}|\t)/.test(lines[i + 1] ?? "")) code.push(lines[++i].replace(/^(?: {4}|\t)/, ""));
        blocks.push({ type: "code", text: code.join("\n") });
      } else {
        const math = mathBlock(lines, i);
        if (math) {
          flushParagraph();
          blocks.push({ type: "math", text: math.text, latex: math.latex, line: i + 1 });
          i = math.end;
        } else paragraph.push(line);
      }
    }
    flushParagraph();
    return blocks;
  }

  function element(tag, text) {
    const node = document.createElement(tag);
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function inlineLatexRange(text, start) {
    const closers = [];
    let end = start;
    let space = false;
    let needsOperand = false;
    inlineLatexTokens.lastIndex = start;
    let match;
    while ((match = inlineLatexTokens.exec(text))) {
      const [token, environment, name, fence] = match;
      const closer = closers.at(-1);
      if (environment === "begin") closers.push("\\end{" + name + "}");
      else if (environment === "end") {
        if (closer !== "\\end{" + name + "}") break;
        closers.pop();
      } else if (fence === "left") closers.push("\\right");
      else if (fence === "right") {
        if (closer !== "\\right") break;
        closers.pop();
      } else if (token === "{") closers.push("}");
      else if (bracketCommands.has(token)) closers.push(bracketCommands.get(token));
      else if ((token === "(" || token === "[") && (!closer || closer === ")" || closer === "]")) {
        if (token === "(" && !closer && space && !needsOperand) break;
        closers.push(token === "(" ? ")" : "]");
      } else if (token === closer || ((token === ")" || token === "]") && (closer === ")" || closer === "]"))) closers.pop();
      else if (!closer) {
        if (/^[ \t]+$/.test(token)) { space = true; continue; }
        if (/^[_^+=*/<>|-]$/.test(token) || /^\\[_^]$/.test(token)) {
          needsOperand = true;
          continue;
        }
        // Outside a group, whitespace before a word normally returns to prose.
        const command = token.startsWith("\\") && token.length > 1;
        const variable = /^(?:[A-Za-z]{1,2}|\d+(?:\.\d+)?)$/.test(token);
        const scriptedOrCalled = /^[A-Za-z]$/.test(token) && /^[(_^\\]/.test(text[inlineLatexTokens.lastIndex] ?? "");
        if (!command && (!variable || (space && !needsOperand && !scriptedOrCalled))) break;
      }
      if (!closers.length) {
        end = inlineLatexTokens.lastIndex;
        space = false;
        needsOperand = unaryMathCommand.test(token) || /^\\{1,2}[,!:;]$/.test(token);
      }
    }
    return { end, incomplete: closers.length > 0 };
  }

  function inlineParts(text, emphasis = true) {
    const tokens = new RegExp([...inlineProtected, ...(emphasis ? inlineEmphasis : []), ...inlineBare].join("|"), "gu");
    const parts = [];
    let offset = 0;
    let match;
    while ((match = tokens.exec(text))) {
      const { codeText, literal, math, dollarMath, strongText, emText, bare, variable } = match.groups;
      let start = match.index;
      let part;
      if (bare || variable) {
        // Keep an attached variable, its scripts, or a short assignment with the command.
        const prefix = bare && text.slice(offset, start).match(adjoiningMath)?.[0];
        start -= prefix?.length ?? 0;
        const range = inlineLatexRange(text, match.index);
        tokens.lastIndex = Math.max(tokens.lastIndex, range.end);
        const original = text.slice(start, tokens.lastIndex);
        part = { type: "math", text: original, latex: range.incomplete ? "" : normalizeBareLatex(original) };
      } else if (codeText !== undefined) part = { type: "code", text: codeText };
      else if (literal !== undefined) part = { type: "text", text: literal };
      else if (math !== undefined || dollarMath !== undefined) part = { type: "math", text: match[0], latex: math ?? dollarMath };
      else part = { type: strongText === undefined ? "em" : "strong", text: strongText ?? emText };
      if (start > offset) parts.push({ type: "text", text: text.slice(offset, start) });
      parts.push(part);
      offset = tokens.lastIndex;
    }
    if (offset < text.length) parts.push({ type: "text", text: text.slice(offset) });
    return parts;
  }

  function appendInline(parent, text, renderMath, emphasis = true) {
    for (const part of inlineParts(text, emphasis)) {
      if (part.type === "text") parent.append(part.text);
      else if (part.type === "math") parent.append(renderMath(part.latex, part.text));
      else if (part.type === "code") parent.append(element("code", part.text));
      else parent.append(appendInline(element(part.type), part.text, renderMath, false));
    }
    return parent;
  }

  // Only MathLive's validated output reaches the inert template. Reject anything
  // beyond static typesetting elements before attaching it to the live document.
  const mathElements = new Set(["span", "svg", "path", "line", "rect", "g"]);
  const mathAttributes = new Set(["class", "style", "aria-hidden", "focusable", "xmlns", "viewBox",
    "preserveAspectRatio", "width", "height", "fill", "stroke", "stroke-width", "d", "x", "y",
    "x1", "x2", "y1", "y2", "transform"]);
  function staticMath(markup) {
    const template = element("template");
    template.innerHTML = markup;
    if (!template.content.firstElementChild || [...template.content.querySelectorAll("*")].some((node) =>
      !mathElements.has(node.localName) || [...node.attributes].some(({ name, value }) =>
        !mathAttributes.has(name) || /[\\]|url\s*\(/i.test(value)))) return null;
    return template.content;
  }

  function init() {
    const panel = document.getElementById("text-render-panel");
    const source = document.getElementById("text-render-source");
    const preview = document.getElementById("text-render-preview");
    const status = document.getElementById("text-render-status");
    const mathLive = root.MathLive;
    const maxLength = core.MAX_SOURCE_LENGTH;
    let initializedMathStyles = false;
    let pending;

    function render() {
      const value = source.value;
      if (value.length > maxLength) {
        preview.replaceChildren();
        status.textContent = "文本超过 10000 字符，已暂停预览。源码完整保留。";
        return;
      }
      const content = document.createDocumentFragment();
      let firstError = "";
      let errorCount = 0;
      function renderMath(latex, original, { line, display = false, list = false } = {}) {
        const box = element(display ? "div" : "span");
        box.className = display ? "text-render-math" : "text-render-math-inline";
        if (list) box.classList.add("text-render-list-math");
        let error;
        const analysis = core.analyzeSource(latex);
        if (!latex.trim() || !analysis.preview) {
          error = analysis.code === "extension" ? "含链接或 HTML 扩展指令" :
            analysis.message.split("，")[0] || "公式分隔符或环境尚未闭合";
        } else if (!mathLive?.validateLatex || !mathLive?.convertLatexToMarkup) {
          error = "排版组件不可用";
        } else {
          try {
            if (mathLive.validateLatex(latex).length) error = "公式未写完或含未识别的指令";
            else {
              if (!initializedMathStyles) {
                // The pinned static renderer installs its stylesheet in the document.
                mathLive.renderMathInElement(element("div"));
                initializedMathStyles = true;
              }
              const fragment = staticMath(mathLive.convertLatexToMarkup(latex, { defaultMode: display ? "math" : "inline-math" }));
              if (fragment) {
                box.setAttribute("role", "math");
                box.setAttribute("aria-label", latex);
                box.append(fragment);
                return box;
              }
              error = "公式含无法显示的内容";
            }
          } catch (failure) {
            console.error("FormulaDesk text formula renderer failed:", failure.name);
            error = "公式无法排版";
          }
        }
        if (!firstError) firstError = (line ? "第 " + line + " 行" : "行内") + error;
        errorCount += 1;
        box.classList.add("text-render-unparsed");
        box.textContent = original;
        return box;
      }

      for (const block of parse(value)) {
        if (block.type === "math") content.append(renderMath(block.latex, block.text, { line: block.line, display: true }));
        else if (block.type === "code") {
          const pre = element("pre");
          pre.append(element("code", block.text));
          content.append(pre);
        } else if (block.type === "list") {
          const list = element(block.start === null ? "ul" : "ol");
          if (block.start !== null) list.start = block.start;
          for (const item of block.items) {
            const row = element("li");
            if (item.latex === undefined) appendInline(row, item.text, renderMath);
            else {
              appendInline(row, item.prefix, renderMath);
              row.append(renderMath(item.latex, item.text, { line: item.line, list: true }));
              appendInline(row, item.suffix, renderMath);
            }
            list.append(row);
          }
          content.append(list);
        } else content.append(appendInline(element(block.type === "heading" ? "h" + block.level : "p"), block.text, renderMath));
      }
      preview.replaceChildren(content);
      status.textContent = firstError ? firstError +
        (errorCount > 1 ? "，共 " + errorCount + " 处未排版" : "") + "。预览中保留对应原文。" : "";
    }

    function schedule() {
      clearTimeout(pending);
      pending = setTimeout(render, 100);
    }
    source.addEventListener("input", (event) => {
      if (event.isComposing) clearTimeout(pending);
      else schedule();
    });
    source.addEventListener("compositionend", schedule);
    panel.addEventListener("keydown", (event) => {
      if ((event.ctrlKey || event.metaKey) && event.key === "Enter") event.stopPropagation();
    });
  }

  if (typeof module !== "undefined" && module.exports) module.exports = { parse, inlineParts };
  else init();
})(typeof window === "undefined" ? {} : window);
