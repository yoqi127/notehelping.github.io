(function () {
  const LS = {
    preset: "zhengli_preset",
    baseUrl: "zhengli_baseUrl",
    apiKey: "zhengli_apiKey",
    model: "zhengli_model",
  };

  const PRESETS = {
    custom: { baseUrl: "", model: "" },
    deepseek: { baseUrl: "https://api.deepseek.com/v1", model: "deepseek-chat" },
    dashscope: { baseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1", model: "qwen-turbo" },
    zhipu: { baseUrl: "https://open.bigmodel.cn/api/paas/v4", model: "glm-4-flash" },
    siliconflow: { baseUrl: "https://api.siliconflow.cn/v1", model: "Qwen/Qwen2.5-7B-Instruct" },
  };

  const dropzone = document.getElementById("dropzone");
  const fileInput = document.getElementById("fileInput");
  const fileRow = document.getElementById("fileRow");
  const fileName = document.getElementById("fileName");
  const clearBtn = document.getElementById("clearBtn");
  const organizeBtn = document.getElementById("organizeBtn");
  const resultBody = document.getElementById("resultBody");
  const mindmapWrap = document.getElementById("mindmapWrap");
  const exportRoot = document.getElementById("exportRoot");
  const resultMeta = document.getElementById("resultMeta");
  const copyBtn = document.getElementById("copyBtn");
  const downloadMdBtn = document.getElementById("downloadMdBtn");
  const downloadPdfBtn = document.getElementById("downloadPdfBtn");
  const downloadMindmapPngBtn = document.getElementById("downloadMindmapPngBtn");
  const fullscreenPreviewBtn = document.getElementById("fullscreenPreviewBtn");
  const previewOverlay = document.getElementById("previewOverlay");
  const previewOverlayInner = document.getElementById("previewOverlayInner");
  const previewOverlayBackdrop = document.getElementById("previewOverlayBackdrop");
  const closePreviewBtn = document.getElementById("closePreviewBtn");
  const apiStatus = document.getElementById("apiStatus");
  const modeHint = document.getElementById("modeHint");
  const presetSelect = document.getElementById("presetSelect");
  const baseUrlInput = document.getElementById("baseUrlInput");
  const modelInput = document.getElementById("modelInput");
  const apiKeyInput = document.getElementById("apiKeyInput");
  const saveSettingsBtn = document.getElementById("saveSettingsBtn");

  let selectedFile = null;
  let lastMarkdown = "";

  function escapeHtml(s) {
    const d = document.createElement("div");
    d.textContent = s;
    return d.innerHTML;
  }

  /**
   * SVG→canvas 时去掉跨域引用；勿删 foreignObject（Mermaid 常用其渲染节点文字，删掉会只剩框线）。
   */
  function sanitizeSvgForCanvasExport(svgString) {
    let s = String(svgString);
    s = s.replace(/<script[\s\S]*?<\/script>/gi, "");
    s = s.replace(/@import\s+[^;]+;/gi, "");
    s = s.replace(/@font-face\s*\{[^}]*\}/gi, "");
    s = s.replace(/url\s*\(\s*["']?https?:\/\/[^)]+\)/gi, "none");
    s = s.replace(/url\s*\(\s*["']?\/\/[^)]+\)/gi, "none");
    s = s.replace(/<\s*image[^>]*(?:xlink:href|href)\s*=\s*["']https?:\/\/[^"']+["'][^>]*\/?>/gi, "");
    s = s.replace(/<\s*use[^>]*(?:xlink:href|href)\s*=\s*["']https?:\/\/[^"']+["'][^>]*\/?>/gi, "");
    s = s.replace(/<\s*feImage[^>]*(?:href|xlink:href)\s*=\s*["']https?:\/\/[^"']+["'][^>]*\/?>/gi, "");
    return s;
  }

  /** 仅导出至「四、按大纲展开的正文」之前，即一～三 */
  function extractMarkdownForPdf(md, mode) {
    if (!md || mode === "full") return md;
    const re = /(?:^|\n)##\s*[四4][、．.][^\n]*/;
    const found = re.exec(md);
    if (!found) return md;
    const at = found.index;
    if (at === 0) return md;
    return md.slice(0, at).trim();
  }

  function extractMermaid(md) {
    if (!md) return { text: "", mermaid: null };
    const re = /```mermaid\s*\n([\s\S]*?)```/gi;
    let first = null;
    let m;
    while ((m = re.exec(md)) !== null) {
      if (first === null) first = m[1].trim();
    }
    let without = md.replace(
      /(?:^|\n)\s*#{1,6}\s*[^\n]*思维导图[^\n]*\s*(?:\r?\n)*```mermaid\s*\n[\s\S]*?```/gi,
      "\n\n"
    );
    without = without.replace(/```mermaid\s*\n[\s\S]*?```/gi, "\n\n");
    const text = without.replace(/\n{3,}/g, "\n\n").trim();
    return { text, mermaid: first };
  }

  /** 复制 / 下载 Markdown 时使用：去掉 mermaid，并附简短提示 */
  function getMarkdownExportText(md) {
    const { text } = extractMermaid(md || "");
    const base = preprocessMathMarkdownStructure(String(text || "")).trim();
    const note =
      "\n\n---\n\n> **提示：** 思维导图未包含在上述内容中，请使用本页「思维导图 PNG」单独下载。";
    return base + note;
  }

  /**
   * 修正模型常犯的围栏错误：语言写在代码块第一行（``` 后单独一行写 math-inline），并支持 $$ 块公式。
   * 不注入 HTML，可供导出 Markdown 使用。
   */
  function preprocessMathMarkdownStructure(md) {
    let s = String(md || "");
    const fenceLangs = [
      "math-inline",
      "latex-inline",
      "tex-inline",
      "katex-inline",
      "math",
      "latex",
      "tex",
      "katex",
      "equation",
    ];
    for (const tag of fenceLangs) {
      const esc = tag.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      s = s.replace(new RegExp("```\\s*\\n\\s*" + esc + "\\s*\\n", "gi"), "```" + tag + "\n");
    }
    s = s.replace(/\$\$([\s\S]*?)\$\$/g, (full, inner) => {
      const t = String(inner).trim();
      if (!t || t.length > 14000) return full;
      return "\n\n```math\n" + t + "\n```\n\n";
    });
    return s;
  }

  /** 代码块外：行内出现「math-inline + LaTeX」时直接渲染为 KaTeX HTML（避免字面量 math-inline） */
  function looksLikeLatexFragment(t) {
    const u = String(t).trim();
    if (u.length < 1 || u.length > 8000) return false;
    if (/\\/.test(u)) return true;
    if (/\w_\w|\w_\{|\^\{|\w\^\d/.test(u)) return true;
    if (/[=<>≈]/.test(u) && /[|_]/.test(u) && /[A-Za-z]/.test(u)) return true;
    if (u.length < 80 && /[A-Za-z]/.test(u) && /[_^|()=]/.test(u)) return true;
    return false;
  }

  function applyOutsideCodeBlocks(md, fn) {
    const parts = String(md || "").split(/(```[\s\S]*?```)/g);
    return parts
      .map((chunk) => {
        if (chunk.startsWith("```")) return chunk;
        return fn(chunk);
      })
      .join("");
  }

  function katexInlineHtml(tex) {
    try {
      return (
        '<span class="katex-inline-wrap">' +
        katex.renderToString(String(tex).trim(), {
          displayMode: false,
          throwOnError: false,
          output: "html",
        }) +
        "</span>"
      );
    } catch {
      return escapeHtml(String(tex));
    }
  }

  /**
   * 模型常见格式：成对 `math-inline … math-inline`（首尾标签），或反引号包住的同内容（会渲染成灰底 code）。
   */
  function preprocessPairedInlineTags(chunk) {
    if (typeof katex === "undefined") return chunk;
    let s = chunk;
    const tags = ["math-inline", "latex-inline", "tex-inline"];
    for (const tag of tags) {
      const esc = tag.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const reTick = new RegExp("`" + esc + "\\s+([^`]+?)\\s+" + esc + "`", "g");
      s = s.replace(reTick, (m, inner) => {
        const t = inner.trim();
        if (!looksLikeLatexFragment(t)) return m;
        try {
          return katexInlineHtml(t);
        } catch {
          return m;
        }
      });
      const rePair = new RegExp(esc + "\\s+([^\\n]+?)\\s+" + esc, "g");
      s = s.replace(rePair, (m, inner) => {
        const t = inner.trim();
        if (!looksLikeLatexFragment(t)) return m;
        try {
          return katexInlineHtml(t);
        } catch {
          return m;
        }
      });
    }
    return s;
  }

  /** 仅开头一个 math-inline + 公式（行尾无闭合标签） */
  function lineReplaceMathInlinePrefix(chunk) {
    if (typeof katex === "undefined") return chunk;
    return chunk.split("\n").map((line) => {
      return line.replace(/\b(?:math-inline|latex-inline|tex-inline)\s+([^\n]+)/g, (m, rest) => {
        const t = rest.trim();
        if (!looksLikeLatexFragment(t)) return m;
        try {
          return katexInlineHtml(t);
        } catch {
          return m;
        }
      });
    }).join("\n");
  }

  function preprocessMathInlineChunks(chunk) {
    let s = preprocessPairedInlineTags(chunk);
    s = lineReplaceMathInlinePrefix(s);
    return s;
  }

  /** 供页面渲染：结构修正 + 行内 math-inline 标签 */
  function preprocessMathForRender(md) {
    let s = preprocessMathMarkdownStructure(md);
    s = applyOutsideCodeBlocks(s, preprocessMathInlineChunks);
    return s;
  }

  function setupMarked() {
    try {
      if (typeof marked === "undefined" || typeof katex === "undefined") return;
      if (!marked.Renderer) {
        marked.setOptions({ gfm: true, breaks: true });
        return;
      }
      const renderer = new marked.Renderer();
      const origCode = renderer.code.bind(renderer);
      const displayMathLangs = new Set(["math", "latex", "tex", "katex", "equation"]);
      const inlineMathLangs = new Set(["math-inline", "latex-inline", "tex-inline", "katex-inline"]);
      renderer.code = function (code, infostring) {
        const lang = (infostring || "").trim().split(/\s+/)[0].toLowerCase();
        if (displayMathLangs.has(lang)) {
          try {
            return (
              '<div class="katex-display">' +
              katex.renderToString(String(code).trim(), {
                displayMode: true,
                throwOnError: false,
                output: "html",
              }) +
              "</div>"
            );
          } catch {
            return "<pre>" + escapeHtml(code) + "</pre>";
          }
        }
        if (inlineMathLangs.has(lang)) {
          try {
            return (
              '<span class="katex-inline-wrap">' +
              katex.renderToString(String(code).trim(), {
                displayMode: false,
                throwOnError: false,
                output: "html",
              }) +
              "</span>"
            );
          } catch {
            return "<code>" + escapeHtml(code) + "</code>";
          }
        }
        return origCode(code, infostring);
      };
      marked.use({
        renderer,
        gfm: true,
        breaks: true,
      });
    } catch (e) {
      console.warn("marked/KaTeX 初始化部分失败", e);
      if (typeof marked !== "undefined" && marked.setOptions) {
        marked.setOptions({ gfm: true, breaks: true });
      }
    }
  }

  function escFlowchartLabel(s) {
    return String(s)
      .replace(/"/g, "'")
      .replace(/[\[\]#]/g, " ")
      .replace(/[()]/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  function buildFlowchartTD(rootLabel, rest) {
    const root = escFlowchartLabel(rootLabel) || "主题";
    let out = "graph LR\n";
    out += `  R["${root}"]\n`;
    if (!rest || !String(rest).trim()) return out;
    const r = String(rest).trim();
    const items = r.includes("\n")
      ? r.split("\n").map((l) => l.trim()).filter(Boolean)
      : r.split(/\s+/).filter(Boolean);
    items.forEach((p, i) => {
      const lab = escFlowchartLabel(p) || `节点${i + 1}`;
      out += `  R --> n${i}["${lab}"]\n`;
    });
    return out;
  }

  function normalizeFlowchartNewlines(s) {
    let t = s.replace(/\r\n/g, "\n").trim();
    if (!/^flowchart\s+/i.test(t) && !/^graph\s+/i.test(t)) return s;
    if (/^flowchart\s+TD\s+\S/.test(t)) {
      t = t.replace(/^flowchart\s+TD\s+/i, "flowchart TD\n");
    }
    if (/^flowchart\s+LR\s+\S/.test(t)) {
      t = t.replace(/^flowchart\s+LR\s+/i, "flowchart LR\n");
    }
    if (/^flowchart\s+TB\s+\S/.test(t)) {
      t = t.replace(/^flowchart\s+TB\s+/i, "flowchart TB\n");
    }
    if (/^graph\s+TD\s+\S/.test(t)) {
      t = t.replace(/^graph\s+TD\s+/i, "graph TD\n");
    }
    if (/^graph\s+LR\s+\S/.test(t)) {
      t = t.replace(/^graph\s+LR\s+/i, "graph LR\n");
    }
    if (/^graph\s+TB\s+\S/.test(t)) {
      t = t.replace(/^graph\s+TB\s+/i, "graph TB\n");
    }
    t = t.replace(/\]\s+([A-Za-z_][A-Za-z0-9_]*\s*-->)/g, "]\n$1");
    return t;
  }

  /** flowchart→graph、去不可见字符、节点 id 中的下划线（Mermaid 对 n1_1 等易解析失败） */
  function finalizeMermaidGraph(code) {
    if (!code || typeof code !== "string") return code;
    let t = code
      .replace(/[\u200B-\u200D\uFEFF]/g, "")
      .replace(/\u00a0/g, " ");
    t = normalizeFlowchartNewlines(t);
    const lines = t.split("\n").map((l) => l.trim()).filter((l) => l.length > 0);
    if (!lines.length) return t;
    lines[0] = lines[0].replace(/^flowchart\s+/i, "graph ");
    lines[0] = lines[0].replace(/^graph\s+(TD|TB|BT)\b/i, "graph LR");
    t = lines.join("\n");
    t = t.replace(/([a-zA-Z]+\d+)(_\d+)+/g, (m) => m.replace(/_/g, "x"));
    return t;
  }

  function multilineMindmapToFlowchart(norm) {
    const lines = norm
      .split("\n")
      .map((l) => l.trim())
      .filter((l) => l.length);
    if (!lines.length || !/^mindmap$/i.test(lines[0])) return null;
    let rootLabel = null;
    const topics = [];
    for (let i = 1; i < lines.length; i++) {
      const l = lines[i];
      const rm = l.match(/^root\s*\(\(([\s\S]*?)\)\)\s*$/);
      if (rm) {
        rootLabel = rm[1].trim();
        continue;
      }
      if (l && !/^mindmap$/i.test(l)) {
        topics.push(l.replace(/^\s+/, "").trim());
      }
    }
    if (!rootLabel) return null;
    return buildFlowchartTD(rootLabel, topics.join("\n"));
  }

  /**
   * mindmap 语法易报错；统一转为 graph LR（从左到右），并修正单行、下划线节点 id 等常见问题。
   */
  function sanitizeMindmapCode(raw) {
    if (!raw || typeof raw !== "string") return raw;
    const s = raw.replace(/\r\n/g, "\n").trim();
    const t = s.trim();
    if (/^flowchart\s+/i.test(t) || /^graph\s+/i.test(t)) {
      return finalizeMermaidGraph(s);
    }
    const norm = s.replace(/（/g, "(").replace(/）/g, ")");
    let m = norm.match(/^mindmap\s+root\s*\(\(([\s\S]*?)\)\)\s*([\s\S]*)$/);
    if (m) return finalizeMermaidGraph(buildFlowchartTD(m[1].trim(), m[2].trim()));
    m = norm.match(/^mindmap\s*\n\s*root\s*\(\(([\s\S]*?)\)\)\s*([\s\S]*)$/);
    if (m) return finalizeMermaidGraph(buildFlowchartTD(m[1].trim(), m[2].trim()));
    const fromMulti = multilineMindmapToFlowchart(norm);
    if (fromMulti) return finalizeMermaidGraph(fromMulti);
    return finalizeMermaidGraph(s);
  }

  function initMermaid() {
    if (typeof mermaid === "undefined") return;
    mermaid.initialize({
      startOnLoad: false,
      securityLevel: "loose",
      theme: "base",
      themeVariables: {
        primaryColor: "#ffffff",
        primaryTextColor: "#111111",
        primaryBorderColor: "#111111",
        lineColor: "#111111",
        secondaryColor: "#f5f5f5",
        tertiaryColor: "#ffffff",
      },
    });
  }

  async function renderMindmap(code) {
    mindmapWrap.innerHTML = "";
    if (!code || !code.trim()) {
      mindmapWrap.innerHTML =
        '<p class="placeholder">暂无思维导图。智能整理成功时，模型会在文末生成 Mermaid 结构图。</p>';
      downloadMindmapPngBtn.disabled = true;
      return;
    }
    const def = sanitizeMindmapCode(code);
    if (typeof mermaid === "undefined" || typeof mermaid.render !== "function") {
      mindmapWrap.innerHTML =
        '<p class="placeholder">未加载 Mermaid 库，请检查网络后刷新页面。</p>';
      downloadMindmapPngBtn.disabled = true;
      return;
    }
    const elId = "mm-" + Date.now() + "-" + Math.random().toString(36).slice(2, 9);
    try {
      const out = await mermaid.render(elId, def);
      const svg = out && out.svg ? out.svg : out;
      mindmapWrap.innerHTML = svg;
      const svgEl = mindmapWrap.querySelector("svg");
      if (svgEl) {
        svgEl.setAttribute("style", "max-width:100%;height:auto;display:block;margin:0 auto;");
      }
    } catch (e) {
      mindmapWrap.innerHTML =
        '<p class="placeholder">思维导图渲染失败：' + escapeHtml(String(e.message || e)) + "</p>";
      downloadMindmapPngBtn.disabled = true;
      return;
    }
    downloadMindmapPngBtn.disabled = !mindmapWrap.querySelector("svg");
  }

  function renderMarkdownToNotes(md) {
    const src = preprocessMathForRender(md || "");
    if (typeof marked !== "undefined" && marked.parse) {
      resultBody.innerHTML = marked.parse(src);
    } else {
      resultBody.innerHTML = "<pre>" + escapeHtml(src) + "</pre>";
    }
  }

  async function displayResult(fullMarkdown) {
    lastMarkdown = fullMarkdown || "";
    const { text, mermaid: mm } = extractMermaid(lastMarkdown);
    renderMarkdownToNotes(text);
    await renderMindmap(mm);
    copyBtn.disabled = !lastMarkdown;
    if (downloadMdBtn) downloadMdBtn.disabled = !lastMarkdown;
    downloadPdfBtn.disabled = !lastMarkdown;
    fullscreenPreviewBtn.disabled = !lastMarkdown;
  }

  function openInternalPreview() {
    if (!lastMarkdown || !previewOverlay || !previewOverlayInner) return;
    previewOverlayInner.innerHTML = "";
    const clone = exportRoot.cloneNode(true);
    clone.removeAttribute("id");
    clone.querySelectorAll("[id]").forEach((el) => el.removeAttribute("id"));
    previewOverlayInner.appendChild(clone);
    previewOverlay.hidden = false;
    document.body.style.overflow = "hidden";
    closePreviewBtn.focus();
  }

  function closeInternalPreview() {
    if (!previewOverlay || !previewOverlayInner) return;
    previewOverlay.hidden = true;
    previewOverlayInner.innerHTML = "";
    document.body.style.overflow = "";
  }

  function loadSettings() {
    const preset = localStorage.getItem(LS.preset) || "custom";
    presetSelect.value = PRESETS[preset] ? preset : "custom";
    baseUrlInput.value = localStorage.getItem(LS.baseUrl) || "";
    modelInput.value = localStorage.getItem(LS.model) || "";
    apiKeyInput.value = localStorage.getItem(LS.apiKey) || "";
    if (presetSelect.value !== "custom") {
      const p = PRESETS[presetSelect.value];
      if (p && (!baseUrlInput.value || !modelInput.value)) {
        baseUrlInput.value = p.baseUrl;
        modelInput.value = p.model;
      }
    }
  }

  function saveSettings() {
    localStorage.setItem(LS.preset, presetSelect.value);
    localStorage.setItem(LS.baseUrl, baseUrlInput.value.trim());
    localStorage.setItem(LS.model, modelInput.value.trim());
    localStorage.setItem(LS.apiKey, apiKeyInput.value.trim());
  }

  presetSelect.addEventListener("change", () => {
    const key = presetSelect.value;
    if (key !== "custom" && PRESETS[key]) {
      baseUrlInput.value = PRESETS[key].baseUrl;
      modelInput.value = PRESETS[key].model;
    }
    saveSettings();
  });

  saveSettingsBtn.addEventListener("click", () => {
    saveSettings();
    modeHint.textContent = "已保存到本机浏览器。";
    setTimeout(() => {
      if (modeHint.textContent === "已保存到本机浏览器。") modeHint.textContent = "";
    }, 2000);
  });

  baseUrlInput.addEventListener("blur", saveSettings);
  modelInput.addEventListener("blur", saveSettings);
  apiKeyInput.addEventListener("blur", saveSettings);

  function setFile(file) {
    if (!file) {
      selectedFile = null;
      fileRow.hidden = true;
      fileName.textContent = "";
      organizeBtn.disabled = true;
      return;
    }
    if (file.type !== "application/pdf" && !file.name.toLowerCase().endsWith(".pdf")) {
      alert("请选择 PDF 文件");
      return;
    }
    selectedFile = file;
    fileRow.hidden = false;
    fileName.textContent = file.name;
    organizeBtn.disabled = false;
  }

  dropzone.addEventListener("click", () => fileInput.click());
  dropzone.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      fileInput.click();
    }
  });

  fileInput.addEventListener("change", () => {
    const f = fileInput.files && fileInput.files[0];
    if (f) setFile(f);
  });

  ["dragenter", "dragover", "dragleave", "drop"].forEach((ev) => {
    dropzone.addEventListener(ev, (e) => {
      e.preventDefault();
      e.stopPropagation();
    });
  });
  dropzone.addEventListener("dragover", () => dropzone.classList.add("dragover"));
  dropzone.addEventListener("dragleave", () => dropzone.classList.remove("dragover"));
  dropzone.addEventListener("drop", (e) => {
    dropzone.classList.remove("dragover");
    const f = e.dataTransfer.files && e.dataTransfer.files[0];
    if (f) setFile(f);
  });

  clearBtn.addEventListener("click", () => {
    fileInput.value = "";
    setFile(null);
  });

  organizeBtn.addEventListener("click", async () => {
    if (!selectedFile) return;
    saveSettings();
    organizeBtn.disabled = true;
    modeHint.textContent = "正在提取并整理，请稍候…";
    resultMeta.textContent = "";
    resultBody.innerHTML = '<p class="placeholder">处理中…</p>';
    mindmapWrap.innerHTML = '<p class="placeholder">处理中…</p>';
    downloadPdfBtn.disabled = true;
    downloadMindmapPngBtn.disabled = true;
    copyBtn.disabled = true;
    if (downloadMdBtn) downloadMdBtn.disabled = true;
    fullscreenPreviewBtn.disabled = true;

    const baseUrl = baseUrlInput.value.trim();
    const apiKey = apiKeyInput.value.trim();
    const model = modelInput.value.trim();

    let pdfBase64;
    try {
      pdfBase64 = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
          const dataUrl = reader.result;
          const i = String(dataUrl).indexOf(",");
          resolve(i >= 0 ? String(dataUrl).slice(i + 1) : "");
        };
        reader.onerror = () => reject(new Error("读取 PDF 失败"));
        reader.readAsDataURL(selectedFile);
      });
    } catch (e) {
      modeHint.textContent = String(e.message || e);
      organizeBtn.disabled = false;
      return;
    }

    try {
      const res = await fetch("/api/organize", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          pdfBase64,
          filename: selectedFile.name,
          baseUrl,
          apiKey,
          model,
        }),
        cache: "no-store",
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || "请求失败");
      }
      const mode = data.mode;
      const pages = data.pages;
      let meta = "";
      if (typeof pages === "number") meta += `共 ${pages} 页 · `;
      if (mode === "llm") meta += "智能整理";
      else if (mode === "fallback_error") meta += "基础模式（智能整理曾失败）";
      else meta += "基础分段模式";
      if (data.apiKeyReceived === false && mode !== "llm") {
        meta += " · 服务端未收到 API Key";
      }
      resultMeta.textContent = meta;

      await displayResult(data.markdown || "");

      if (data.apiKeyReceived === false && apiKey) {
        modeHint.textContent =
          "请求已发出，但服务端仍判定未收到 Key。请重启本地服务（已更新接口传输方式）后重试。";
      } else if (mode === "llm") {
        modeHint.textContent =
          "已按「先大纲与思维导图，再分层正文」生成；若仍不理想，可换模型或缩短 PDF 后重试。";
      } else if (mode === "fallback_error") {
        modeHint.textContent =
          "已收到 API Key，但大模型调用失败。请查看正文中的错误说明，并检查 Key、余额、模型名与网络。";
      } else {
        modeHint.textContent =
          "当前为基础模式（仅机械摘录）。填写 API Key、保存设置后重新整理，可获得结构化大纲与分层正文。";
      }
    } catch (err) {
      lastMarkdown = "";
      resultBody.innerHTML =
        '<p class="placeholder">' + escapeHtml(String(err.message || err)) + "</p>";
      mindmapWrap.innerHTML = '<p class="placeholder">—</p>';
      copyBtn.disabled = true;
      if (downloadMdBtn) downloadMdBtn.disabled = true;
      downloadPdfBtn.disabled = true;
      downloadMindmapPngBtn.disabled = true;
      fullscreenPreviewBtn.disabled = true;
      modeHint.textContent = "";
    } finally {
      organizeBtn.disabled = false;
    }
  });

  fullscreenPreviewBtn.addEventListener("click", () => {
    openInternalPreview();
  });
  closePreviewBtn.addEventListener("click", () => {
    closeInternalPreview();
  });
  previewOverlayBackdrop.addEventListener("click", () => {
    closeInternalPreview();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && previewOverlay && !previewOverlay.hidden) {
      closeInternalPreview();
    }
  });

  copyBtn.addEventListener("click", async () => {
    if (!lastMarkdown) return;
    try {
      await navigator.clipboard.writeText(getMarkdownExportText(lastMarkdown));
      copyBtn.textContent = "已复制";
      modeHint.textContent = "已复制不含思维导图的 Markdown；导图请用「思维导图 PNG」单独下载。";
      setTimeout(() => {
        if (
          modeHint.textContent === "已复制不含思维导图的 Markdown；导图请用「思维导图 PNG」单独下载。"
        ) {
          modeHint.textContent = "";
        }
      }, 6000);
      setTimeout(() => {
        copyBtn.textContent = "复制 Markdown";
      }, 2000);
    } catch {
      alert("复制失败，请手动选择文本复制。");
    }
  });

  if (downloadMdBtn) {
    downloadMdBtn.addEventListener("click", () => {
      if (!lastMarkdown) return;
      const content = getMarkdownExportText(lastMarkdown);
      const blob = new Blob([content], { type: "text/markdown;charset=utf-8" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = "内容整理_" + new Date().toISOString().slice(0, 10) + ".md";
      a.click();
      URL.revokeObjectURL(a.href);
      modeHint.textContent = "已下载 .md（不含思维导图）。导图请使用「思维导图 PNG」单独下载。";
      setTimeout(() => {
        if (modeHint.textContent.startsWith("已下载 .md")) modeHint.textContent = "";
      }, 6000);
    });
  }

  downloadPdfBtn.addEventListener("click", async () => {
    if (!lastMarkdown || typeof html2pdf === "undefined") {
      alert("暂无可导出内容或缺少 html2pdf 库。");
      return;
    }
    const modeEl = document.querySelector('input[name="pdfExportMode"]:checked');
    const pdfMode = modeEl && modeEl.value === "outline" ? "outline" : "full";
    const mdForPdf = extractMarkdownForPdf(lastMarkdown, pdfMode);
    const fullMd = lastMarkdown;
    downloadPdfBtn.disabled = true;
    if (downloadMdBtn) downloadMdBtn.disabled = true;
    exportRoot.classList.add("pdf-capture");
    const opt = {
      margin: [10, 10, 10, 10],
      filename: "内容整理_" + new Date().toISOString().slice(0, 10) + ".pdf",
      image: { type: "jpeg", quality: 0.92 },
      html2canvas: {
        scale: 1.5,
        useCORS: true,
        allowTaint: true,
        backgroundColor: "#ffffff",
        logging: false,
        onclone: (_clonedDoc, clonedEl) => {
          const root =
            clonedEl && clonedEl.id === "exportRoot"
              ? clonedEl
              : clonedEl && clonedEl.querySelector
                ? clonedEl.querySelector("#exportRoot") || clonedEl
                : null;
          if (!root || !root.querySelectorAll) return;
          const body = root.querySelector("#resultBody") || root.querySelector(".result-body");
          if (body) {
            body.style.maxHeight = "none";
            body.style.overflow = "visible";
          }
          root.querySelectorAll("svg").forEach((s) => {
            s.style.maxWidth = "none";
            s.style.width = "auto";
            s.style.height = "auto";
          });
        },
      },
      jsPDF: { unit: "mm", format: "a4", orientation: "portrait" },
      pagebreak: { mode: ["avoid-all", "css", "legacy"] },
    };
    try {
      if (pdfMode === "outline") {
        await displayResult(mdForPdf);
        await new Promise((r) => setTimeout(r, 450));
      } else {
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      }
      const saveRet = html2pdf().set(opt).from(exportRoot).save();
      if (saveRet && typeof saveRet.then === "function") {
        await saveRet;
      }
      modeHint.textContent = "已生成 PDF（不含思维导图）。请使用「思维导图 PNG」单独下载导图。";
      setTimeout(() => {
        if (modeHint.textContent.startsWith("已生成 PDF（不含思维导图）")) modeHint.textContent = "";
      }, 7000);
    } catch (e) {
      alert("导出 PDF 失败：" + (e && e.message ? e.message : String(e)));
    } finally {
      try {
        if (pdfMode === "outline") {
          await displayResult(fullMd);
        }
      } catch (restoreErr) {
        console.error(restoreErr);
        lastMarkdown = fullMd;
        const { text, mermaid: mm } = extractMermaid(fullMd);
        renderMarkdownToNotes(text);
        try {
          await renderMindmap(mm);
        } catch (e2) {
          console.error(e2);
        }
        copyBtn.disabled = !lastMarkdown;
        if (downloadMdBtn) downloadMdBtn.disabled = !lastMarkdown;
        downloadPdfBtn.disabled = !lastMarkdown;
        fullscreenPreviewBtn.disabled = !lastMarkdown;
      }
      exportRoot.classList.remove("pdf-capture");
      downloadPdfBtn.disabled = !lastMarkdown;
      if (downloadMdBtn) downloadMdBtn.disabled = !lastMarkdown;
    }
  });

  downloadMindmapPngBtn.addEventListener("click", async () => {
    const wrap = mindmapWrap;
    const svg = wrap.querySelector("svg");
    if (!svg) {
      alert("暂无思维导图图像，请先完成智能整理并确保 Mermaid 渲染成功。");
      return;
    }
    const prevOverflow = wrap.style.overflow;
    const prevMaxH = wrap.style.maxHeight;
    const prevMaxW = wrap.style.maxWidth;
    const prevMinW = wrap.style.minWidth;
    wrap.style.overflow = "visible";
    wrap.style.maxHeight = "none";
    wrap.style.maxWidth = "none";
    wrap.style.minWidth = "max-content";
    svg.style.maxWidth = "none";
    try {
      if (typeof html2canvas === "undefined") {
        throw new Error("缺少 html2canvas 库，请刷新页面重试。");
      }
      const w = Math.max(wrap.scrollWidth, wrap.offsetWidth, 1);
      const h = Math.max(wrap.scrollHeight, wrap.offsetHeight, 1);
      const canvas = await html2canvas(wrap, {
        scale: 2,
        useCORS: true,
        allowTaint: true,
        backgroundColor: "#ffffff",
        logging: false,
        width: w,
        height: h,
        windowWidth: w,
        windowHeight: h,
        scrollX: 0,
        scrollY: 0,
        x: 0,
        y: 0,
        onclone: (_doc, cloned) => {
          const node = cloned.querySelector("#mindmapWrap") || cloned;
          node.style.overflow = "visible";
          node.style.maxHeight = "none";
          node.style.maxWidth = "none";
          const s = node.querySelector("svg");
          if (s) {
            s.style.maxWidth = "none";
            s.style.width = "auto";
            s.style.height = "auto";
          }
        },
      });
      await new Promise((resolve, reject) => {
        canvas.toBlob((b) => {
          if (!b) {
            reject(new Error("无法生成 PNG"));
            return;
          }
          const a = document.createElement("a");
          a.href = URL.createObjectURL(b);
          a.download = "思维导图.png";
          a.click();
          URL.revokeObjectURL(a.href);
          resolve();
        }, "image/png");
      });
    } catch (e) {
      const msg = e && e.message ? e.message : String(e);
      try {
        const raw = new XMLSerializer().serializeToString(svg);
        const safe = sanitizeSvgForCanvasExport(raw);
        const a = document.createElement("a");
        a.href = URL.createObjectURL(new Blob([safe], { type: "image/svg+xml;charset=utf-8" }));
        a.download = "思维导图.svg";
        a.click();
        URL.revokeObjectURL(a.href);
        alert(
          "PNG 导出失败（" +
            msg +
            "）。已改为下载 SVG；也可刷新页面后重试「思维导图 PNG」。"
        );
      } catch (e2) {
        alert("导出 PNG 失败：" + msg + (e2 && e2.message ? "；" + e2.message : ""));
      }
    } finally {
      wrap.style.overflow = prevOverflow;
      wrap.style.maxHeight = prevMaxH;
      wrap.style.maxWidth = prevMaxW;
      wrap.style.minWidth = prevMinW;
      svg.style.maxWidth = "";
    }
  });

  setupMarked();
  initMermaid();
  loadSettings();

  fetch("/api/health")
    .then((r) => {
      if (!r.ok) throw new Error();
      return r.json();
    })
    .then(() => {
      apiStatus.textContent = "服务已连接";
      apiStatus.classList.add("ok");
    })
    .catch(() => {
      apiStatus.textContent = "无法连接服务";
      apiStatus.classList.add("warn");
    });
})();
