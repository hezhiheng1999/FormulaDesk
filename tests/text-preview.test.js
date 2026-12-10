"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { parse, inlineParts } = require("../src/text-preview.js");

test("Markdown prose and bare display formulas can share the same document", () => {
  const fraction = String.raw`\frac{a}{b}`;
  const input = ["# 功率比", "令 a 和 b 都是正数。", fraction, "结果无量纲。", "", "E=mc^2"].join("\n");
  assert.deepEqual(parse(input), [
    { type: "heading", level: 1, text: "功率比" },
    { type: "paragraph", text: "令 a 和 b 都是正数。" },
    { type: "math", text: fraction, latex: fraction, line: 3 },
    { type: "paragraph", text: "结果无量纲。" },
    { type: "math", text: "E=mc^2", latex: "E=mc^2", line: 6 },
  ]);
});

test("ordinary words, currency, identifiers and code stay out of the math parser", () => {
  const input = [
    "x", "123", "价格 $5 和 $10。", "signal_power", String.raw`See \alpha for details.`, "",
    "- **变量** `x_i`", "- 说明", "", "```latex", String.raw`\frac{a}{b}`, "```",
  ].join("\n");
  assert.deepEqual(parse(input), [
    { type: "paragraph", text: "x\n123\n价格 $5 和 $10。\nsignal_power\nSee \\alpha for details." },
    { type: "list", start: null, items: [{ text: "**变量** `x_i`", line: 7 }, { text: "说明", line: 8 }] },
    { type: "code", text: String.raw`\frac{a}{b}` },
  ]);
});

test("a multiline TeX environment keeps its row and column separators together", () => {
  const aligned = String.raw`\begin{aligned}
x &= 1 \\
y &= 2
\end{aligned}`;
  assert.deepEqual(parse(aligned), [{ type: "math", text: aligned, latex: aligned, line: 1 }]);
});

test("an ordered Markdown list recognizes bare formulas and keeps the prose labels", () => {
  const first = String.raw`\frac{p}{q}=\tfrac{1}{2}`;
  const escaped = String.raw`\mathcal{G}\\!\left[z\_{n}\right]=\sqrt{5}`;
  const plain = "核对结果，再填写单位。";
  const [list] = parse(["1. " + first, "2. 候选： " + escaped + "；", "3. " + plain].join("\n"));
  assert.deepEqual(list.items[0], { text: first, prefix: "", suffix: "", latex: first, line: 1 });
  assert.deepEqual(list.items[1], { text: escaped, prefix: "候选： ", suffix: "；",
    latex: String.raw`\mathcal{G}\!\left[z_{n}\right]=\sqrt{5}`, line: 2 });
  assert.deepEqual(list.items[2], { text: plain, line: 3 });
});

test("TeX literal underscores and matrix row breaks before punctuation retain their meaning", () => {
  const original = String.raw`\text{A\_{B}}+\begin{matrix}a&b\\,\alpha&d\end{matrix}`;
  assert.equal(parse("- " + original)[0].items[0].latex, original);
});

test("a numbered item can end with prose after a series of standalone equations", () => {
  const equations = String.raw`\theta\_{p}=\frac{3}{5}， \mathcal{F}\left(x,y\right)=2, \text{左，右}=z`;
  const prose = "，依据定义计算 **两个结果**；";
  const [list] = parse(["1. " + equations + prose, String.raw`2. 乙：\frac{1}{7}`, "3. 记录结果。"].join("\n"));
  assert.deepEqual(list.items[0], {
    text: equations, prefix: "", suffix: prose,
    latex: String.raw`\theta_{p}=\frac{3}{5}, \mathcal{F}\left(x,y\right)=2, \text{左，右}=z`,
    line: 1,
  });
  assert.equal(list.items[1].latex, String.raw`\frac{1}{7}`);
  assert.equal(list.items[2].latex, undefined);
});

test("a bare coordinate in the prose suffix of a list item is an inline formula", () => {
  const equation = String.raw`q=-\left(p-r\right)`;
  const coordinate = String.raw`\left(c,c\right)`;
  const [list] = parse("3. " + equation + "，直线经过示例点" + coordinate + "、斜率为负。");
  const [item] = list.items;
  assert.equal(item.latex, equation);
  assert.deepEqual(inlineParts(item.suffix), [
    { type: "text", text: "，直线经过示例点" },
    { type: "math", text: coordinate, latex: coordinate },
    { type: "text", text: "、斜率为负。" },
  ]);
});

test("inline math keeps argument groups and an adjoining equation together", () => {
  const ratio = String.raw`x=\frac{a}{b}+c^2`;
  const root = String.raw`\sqrt[3]{x}+\alpha`;
  assert.deepEqual(inlineParts("令 " + ratio + "，then use " + root + " for details."), [
    { type: "text", text: "令 " },
    { type: "math", text: ratio, latex: ratio },
    { type: "text", text: "，then use " },
    { type: "math", text: root, latex: root },
    { type: "text", text: " for details." },
  ]);
});

test("an attached function subscript and copied thin space stay inside one inline integral", () => {
  const original = String.raw`Q\_{n}\left(t\le s\right)=\int\_{0}^{s}g\_{n}(u)\\, \mathrm{d}u`;
  const equation = String.raw`Q_{n}\left(t\le s\right)=\int_{0}^{s}g_{n}(u)\, \mathrm{d}u`;
  assert.deepEqual(inlineParts("概率为" + original + "，后续说明。"), [
    { type: "text", text: "概率为" },
    { type: "math", text: original, latex: equation },
    { type: "text", text: "，后续说明。" },
  ]);
});

test("inline code, raw HTML, and paths have no implicit formula spans", () => {
  const plain = String.raw`保存到 C:\alpha\beta，<span data-value="\alpha">保留</span>，并写出 ` +
    "\x60\\sqrt{x}\x60。";
  const parts = inlineParts(plain);
  assert.deepEqual(parts.filter(part => part.type === "math"), []);
  assert.deepEqual(parts.filter(part => part.type === "code"), [{ type: "code", text: String.raw`\sqrt{x}` }]);
});

test("inline dollar delimiters work without absorbing prices or escaped dollars", () => {
  const formula = String.raw`x=\frac{a}{b}`;
  const text = String.raw`标价 $5 或 $10，字面 \$，公式 $${formula}$ 到此结束。`;
  const parts = inlineParts(text);
  assert.deepEqual(parts.filter(part => part.type === "math"), [{ type: "math", text: "$" + formula + "$", latex: formula }]);
  assert.equal(parts.map(part => part.text).join(""), text);
});

test("a copied pair of escaped parentheses and a numeric coefficient render in the same item", () => {
  const wrapped = String.raw`\\(\sqrt{0.3}\\)`;
  const coefficient = "2v^2=0.6";
  const text = "把系数写成 " + wrapped + "，则 " + coefficient + "，规格 5kg 保留。";
  assert.deepEqual(inlineParts(text), [
    { type: "text", text: "把系数写成 " },
    { type: "math", text: wrapped, latex: String.raw`\sqrt{0.3}` },
    { type: "text", text: "，则 " },
    { type: "math", text: coefficient, latex: coefficient },
    { type: "text", text: "，规格 5kg 保留。" },
  ]);
  assert.deepEqual(parse(wrapped), [
    { type: "math", text: wrapped, latex: String.raw`\sqrt{0.3}`, line: 1 },
  ]);
});

test("math scripts and short equations in prose leave identifiers and ordinary numbers alone", () => {
  const input = String.raw`扰动 x=1+2g=0，令 R\_i 和 x\^2 生效。编号 x，规格 signal_power=28，价格 $5。`;
  const parts = inlineParts(input);
  assert.deepEqual(parts.filter(part => part.type === "math").map(part => part.latex), ["x=1+2g=0", "R_i", "x^2"]);
  assert.equal(parts.map(part => part.text).join(""), input);
});

test("inline matrices keep nested groups, two columns and their real row breaks", () => {
  const matrix = String.raw`\begin{bmatrix}1&\frac{1}{2}\\3&4\end{bmatrix}`;
  assert.deepEqual(inlineParts("矩阵为" + matrix + "，继续。"), [
    { type: "text", text: "矩阵为" },
    { type: "math", text: matrix, latex: matrix },
    { type: "text", text: "，继续。" },
  ]);
});

test("spaced function arguments and bracket commands bound an inline formula", () => {
  const formula = String.raw`\sin x+\lvert y\rvert`;
  assert.deepEqual(inlineParts("Use " + formula + " for details."), [
    { type: "text", text: "Use " },
    { type: "math", text: formula, latex: formula },
    { type: "text", text: " for details." },
  ]);
});

test("a function assignment and a copied thin space before plain dx stay intact", () => {
  const original = String.raw`f(x)=\int_0^x g(t)\\, dt`;
  const latex = String.raw`f(x)=\int_0^x g(t)\, dt`;
  assert.deepEqual(inlineParts("定义 " + original + " for positive inputs."), [
    { type: "text", text: "定义 " },
    { type: "math", text: original, latex },
    { type: "text", text: " for positive inputs." },
  ]);
});

test("a bare formula can finish its TeX argument on the next physical line", () => {
  const formula = String.raw`\frac{a+
b}{c}`;
  assert.deepEqual(parse(formula + "\n后续正文。"), [
    { type: "math", text: formula, latex: formula, line: 1 },
    { type: "paragraph", text: "后续正文。" },
  ]);
});

test("a malformed bare formula does not consume a later Markdown heading", () => {
  assert.deepEqual(parse(String.raw`\sqrt{x` + "\n# 后续说明\n继续。"), [
    { type: "math", text: String.raw`\sqrt{x`, latex: String.raw`\sqrt{x`, line: 1 },
    { type: "heading", level: 1, text: "后续说明" },
    { type: "paragraph", text: "继续。" },
  ]);
});

test("an unclosed inline argument is marked for original-text fallback", () => {
  const expected = [
    [String.raw`\frac{a}`, "{b"],
    [String.raw`\sqrt[3]`, "{x"],
  ];
  for (const [prefix, tail] of expected) {
    const source = "Use " + prefix + tail + " when ready.\nContinue here.";
    const parts = inlineParts(source);
    assert.equal(parts.map(part => part.text).join(""), source);
    assert.deepEqual(parts.filter(part => part.type === "math"), [{ type: "math", text: prefix, latex: "" }]);
  }
});

test("derivatives, conditional probabilities and integrals remain complete bare lines", () => {
  for (const latex of [
    String.raw`z'=z e^{\mathrm{j}\phi}`,
    String.raw`f'(x)=\lim_{h\to0}\frac{f(x+h)-f(x)}{h}`,
    String.raw`P(A\mid B)=\frac{P(A\cap B)}{P(B)}`,
    String.raw`\int_a^b f(x)\,\mathrm{d}x=F(b)-F(a)`,
  ]) {
    assert.deepEqual(parse(latex), [{ type: "math", text: latex, latex, line: 1 }]);
  }
});

test("a nested environment closes at the end of the outer environment", () => {
  const matrix = String.raw`\begin{matrix}
\begin{matrix}
1 & 2
\end{matrix}
\end{matrix}`;
  assert.deepEqual(parse(matrix + "\n后续说明"), [
    { type: "math", text: matrix, latex: matrix, line: 1 },
    { type: "paragraph", text: "后续说明" },
  ]);
});

test("an unfinished display block leaves later Markdown visible", () => {
  assert.deepEqual(parse("$$\n\n# 后续说明"), [
    { type: "math", text: "$$", latex: "", line: 1 },
    { type: "heading", level: 1, text: "后续说明" },
  ]);
});

test("supported formulas stay complete and renderable across punctuation and prose variants", () => {
  const context = vm.createContext({
    exports: {}, module: { exports: {} }, HTMLElement: class {}, URL,
    console: { log() {}, warn() {}, error() {} },
  });
  vm.runInContext(fs.readFileSync(path.join(__dirname, "../vendor/mathlive.min.js"), "utf8"), context, { timeout: 10000 });
  const { validateLatex, convertLatexToMarkup } = context.exports;
  const cases = [
    [String.raw`\frac{a}{b}`],
    [String.raw`\left(c,c\right)`],
    [String.raw`\left[x,\sqrt{y}\right)`],
    [String.raw`\begin{bmatrix}a&b\\c&d\end{bmatrix}`],
    [String.raw`\mathbb E\left[Z\right]`],
    [String.raw`\langle u,v\rangle = 0`],
    [String.raw`P\_{k}\left(z\le q\right)=\int\_{0}^{q}g\_{k}(v)\\,\mathrm{d}v`,
     String.raw`P_{k}\left(z\le q\right)=\int_{0}^{q}g_{k}(v)\,\mathrm{d}v`],
    ["$E=mc^2$", "E=mc^2"],
  ];
  const contexts = [
    ["考虑", "，接着说明。"],
    ["令 ", "；再比较结果。"],
    ["Use ", " for details."],
    ["示例：", "、区间与单位。"],
  ];
  for (const [input, latex = input] of cases) {
    assert.deepEqual(Array.from(validateLatex(latex)), [], latex);
    assert.match(convertLatexToMarkup(latex, { defaultMode: "inline-math" }), /ML__latex/);
    for (const [before, after] of contexts) {
      const source = before + input + after;
      const parts = inlineParts(source);
      assert.deepEqual(parts.filter(part => part.type === "math"), [{ type: "math", text: input, latex }], source);
      assert.equal(parts.map(part => part.text).join(""), source);
    }
  }
});
