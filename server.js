import "dotenv/config";
import express from "express";
import cors from "cors";
import multer from "multer";
import path from "path";
import { fileURLToPath } from "url";
import pdfParse from "pdf-parse";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 32 * 1024 * 1024,
    fieldSize: 128 * 1024,
  },
});

app.use(
  cors({
    allowedHeaders: ["Content-Type", "Authorization", "X-API-Key", "X-API-Base-URL", "X-API-Model"],
  })
);
app.use((req, res, next) => {
  if (req.path.endsWith(".js") || req.path.endsWith(".css") || req.path.endsWith(".html")) {
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
  }
  next();
});
app.use(express.static(path.join(__dirname, "public")));

app.get("/api/health", (_req, res) => {
  const key = process.env.OPENAI_API_KEY;
  res.json({ ok: true, llmReady: Boolean(key && key.trim()) });
});

const MAX_CHARS = 120_000;

const SYSTEM_PROMPT = `你是专业的学习笔记整理助手。用户会提供从 PDF 提取的纯文本（可能含页眉页脚、断行噪声）。你的任务是**先抽象出文档的逻辑骨架，再按骨架分层展开**，而不是按原文段落顺序复述。

**语言：** 全文必须使用**简体中文**。若原文为英文或其它语言，请**翻译并整理为中文**，术语可在括号内保留英文原文。

**数学与符号：** 公式须准确：
- **推荐**：独立公式用 \`\`\`math\`\`\` 或 \`\`\`math-inline\`\`\` 围栏（第一行写语言名，换行写 LaTeX）；不要用成对的「math-inline … math-inline」或反引号包裹（易渲染失败）。
- 行内：\`\`\`math-inline\`\`\` 换行后写 LaTeX；块级用 \`\`\`math\`\`\` 或 \`$$…$$\`。
- 在代码块内按标准 LaTeX 书写；避免在正文里裸用 \`$\` 与 Markdown 冲突。

**严禁（非常重要）：**
- **禁止**按「段落 1、段落 2…」或 PDF 提取顺序逐段罗列。
- **禁止**把全文拆成无标题的长列表；正文必须有清晰的 \`###\` / \`####\` 小标题层级。
- **禁止**在大纲出现之前写大段细节；细节只出现在「四、按大纲展开的正文」里。

**输出顺序（必须严格遵守，不得调换）：**

## 一、核心主题与用途
2～4 句话：文档主题、读者对象、使用场景。

## 二、内容大纲（逻辑骨架）
只写**结构**，不写长解释。使用多级有序或无序列表，体现从总到分的关系（如：总主题 → 若干大主题 → 每个大主题下的子主题）。每条用**简短中文短语**（可带关键术语），条数与后文「四」中的章节一一对应。此处**不要**展开定义、公式或长段说明。

## 三、思维导图（Mermaid）
紧跟「二」，给出**唯一一个** \`graph LR\` 代码块（不要用 \`mindmap\`；**从左到右**展开层级）。根主题与分支与「二」**同构**，用中文短语。

**硬性要求：**
- 第一行必须是 \`graph LR\`，且**必须与下一行换行分开**（不要把整图写在一行）。
- 第二行起：中心节点 \`R["核心主题"]\`，子节点用 \`R --> n1["子主题1"]\` 等形式串联；**每条语句单独一行**；节点 id 只用字母与数字（如 \`n1\`、\`n2\`），**不要用下划线**（避免 \`n1_1\`）；标签一律用英文双引号包裹；标签内不要出现英文双引号 \`"\`。

\`\`\`mermaid
graph LR
  R["核心主题短语"]
  R --> n1["大主题A"]
  R --> n2["大主题B"]
  n1 --> n3["子主题A1"]
\`\`\`

## 四、按大纲展开的正文
**仅在本节**按「二」中的结构逐层展开：
- 对大纲中每一个**大主题**使用 \`### 大主题标题\`（与「二」中的名称一致或明显对应）。
- 其下用 \`#### 子主题\` 或加粗小标题组织要点。
- 每一小块尽量包含：**一句话小结** + **要点列表**（合并同类信息，不要机械对应原文段落）。
- 需要保留的代码、数据类型名、函数名、重要公式放在对应小节下。
- 若某处原文噪声大，可写「原文此处不清晰」。

## 五、关键概念与术语
表格或列表：术语 | 含义或要点（简明）。

## 六、结论与可迁移收获
核心结论；可执行建议或自测问题（2～3 个）。

**质量要求：**
- 忠实原文，不编造重要事实。
- 大纲与思维导图、正文三者的**层级与主题名称**应一致，读者能对照阅读。
- 优先可检索的具体信息，避免空话。`;

function fallbackOrganize(text, originalName) {
  const cleaned = text.replace(/\r\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  const paras = cleaned.split(/\n\n+/).filter((p) => p.length > 0);
  const preview = paras.slice(0, 2).join("\n\n");
  const sample = paras
    .slice(0, 8)
    .map((p) => p.replace(/\n/g, " ").slice(0, 120))
    .filter(Boolean);
  return `## 一、核心主题与用途\n\n未检测到有效的大模型 API（或请求失败），无法做**语义归纳与分层**。以下为**机械摘录**（文件名：${originalName}），仅供临时查看。**要获得「先大纲再分层正文」的整理，请在左侧填写 API Key 并保存后重新整理。**\n\n${preview.slice(0, 600)}${preview.length > 600 ? "…" : ""}\n\n## 二、内容大纲（逻辑骨架）\n\n- （基础模式无法自动生成逻辑大纲，请使用智能整理。）\n\n## 三、思维导图（Mermaid）\n\n\`\`\`mermaid\ngraph LR\n  R["请使用智能整理"]\n  R --> n1["填写 API Key"]\n  R --> n2["保存设置"]\n  R --> n3["重新整理"]\n\`\`\`\n\n## 四、按大纲展开的正文\n\n以下为提取文本的前若干片段（非按教学逻辑组织）：\n\n${sample.map((s, i) => `- 摘录 ${i + 1}：${s}${s.length >= 120 ? "…" : ""}`).join("\n")}\n\n## 五、关键概念与术语\n\n（需智能整理从原文抽取。）\n\n## 六、结论与可迁移收获\n\n- 请配置大模型后重新生成结构化笔记。\n`;
}

function pickLlmConfig(body, req) {
  const h = (req && req.headers) || {};
  const headerKey = String(h["x-api-key"] || "").trim();
  const headerBase = String(h["x-api-base-url"] || "").trim();
  const headerModel = String(h["x-api-model"] || "").trim();
  const bodyApi = body != null && body.apiKey != null ? String(body.apiKey).trim() : "";
  const bodyBase = body != null && body.baseUrl != null ? String(body.baseUrl).trim() : "";
  const bodyModel = body != null && body.model != null ? String(body.model).trim() : "";
  const apiKey = String(bodyApi || headerKey || process.env.OPENAI_API_KEY || "").trim();
  const baseRaw = String(
    bodyBase || headerBase || process.env.OPENAI_BASE_URL || "https://api.openai.com/v1"
  ).trim();
  const base = baseRaw.replace(/\/$/, "");
  const model = String(bodyModel || headerModel || process.env.OPENAI_MODEL || "gpt-4o-mini").trim();
  return { apiKey, base, model };
}

/** mindmap 易报错；统一转为 graph LR（与 public/app.js 一致） */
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

/** 模型常把整条图写在一行；需每条语句换行，否则会 No diagram type detected */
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

function sanitizeMermaidMindmapInner(raw) {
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

function fixMermaidMindmapInMarkdown(markdown) {
  if (!markdown || typeof markdown !== "string") return markdown;
  return markdown.replace(/```mermaid\n([\s\S]*?)```/gi, (_full, inner) => {
    const fixed = sanitizeMermaidMindmapInner(inner);
    return "```mermaid\n" + fixed + "\n```";
  });
}

/** 与前端一致：语言写在代码块首行时的围栏修正 + $$ 块公式 */
function preprocessMathFencesForApi(md) {
  if (!md || typeof md !== "string") return md;
  let s = md;
  const tags = [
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
  for (const tag of tags) {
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

/** 将模型常用的 latex/tex 围栏统一为 math，便于前端 KaTeX 渲染 */
async function organizeWithLLM(text, req) {
  const { apiKey, base, model } = pickLlmConfig(req.body || {}, req);
  if (!apiKey) {
    return null;
  }
  const bodyReq = {
    model,
    messages: [
      { role: "system", content: SYSTEM_PROMPT },
      {
        role: "user",
        content: `以下是从 PDF 提取的文本（可能含噪声）。请先通读，归纳逻辑结构，再按系统要求的顺序输出：先「内容大纲」与「思维导图」，再按大纲分层写正文；不要按段落顺序编号。\n\n---\n${text}\n---`,
      },
    ],
    temperature: 0.2,
  };
  const res = await fetch(`${base}/chat/completions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify(bodyReq),
  });
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`模型请求失败 ${res.status}: ${errText.slice(0, 500)}`);
  }
  const data = await res.json();
  const content = data?.choices?.[0]?.message?.content;
  if (!content) {
    throw new Error("模型返回为空");
  }
  return content;
}

const jsonParser = express.json({ limit: "48mb" });

app.post(
  "/api/organize",
  (req, res, next) => {
    const ct = (req.headers["content-type"] || "").toLowerCase();
    if (ct.includes("application/json")) {
      return jsonParser(req, res, next);
    }
    return upload.single("pdf")(req, res, next);
  },
  async (req, res) => {
    try {
      let buffer;
      let originalname;

      if (req.body && typeof req.body.pdfBase64 === "string" && req.body.pdfBase64.length > 0) {
        originalname = String(req.body.filename || "upload.pdf");
        if (!originalname.toLowerCase().endsWith(".pdf")) {
          return res.status(400).json({ error: "仅支持 .pdf 格式" });
        }
        try {
          buffer = Buffer.from(req.body.pdfBase64, "base64");
        } catch {
          return res.status(400).json({ error: "PDF 数据无效" });
        }
        if (!buffer.length) {
          return res.status(400).json({ error: "PDF 数据为空" });
        }
        if (buffer.length > 32 * 1024 * 1024) {
          return res.status(400).json({ error: "PDF 超过 32MB" });
        }
      } else {
        if (!req.file || !req.file.buffer) {
          return res.status(400).json({ error: "请上传 PDF 文件" });
        }
        buffer = req.file.buffer;
        originalname = req.file.originalname;
        if (!originalname.toLowerCase().endsWith(".pdf")) {
          return res.status(400).json({ error: "仅支持 .pdf 格式" });
        }
      }

      const cfgProbe = pickLlmConfig(req.body || {}, req);
      console.log(
        "[内容整理器] 整理请求 · API Key 字符数:",
        cfgProbe.apiKey.length,
        "· 模型:",
        cfgProbe.model || "(空)",
        "· JSON:",
        Boolean(req.body && req.body.pdfBase64)
      );

      const data = await pdfParse(buffer);
      let text = (data.text || "").trim();
      if (!text) {
        return res.status(400).json({ error: "未能从 PDF 中提取文字（可能是扫描件，需 OCR）" });
      }
      let truncated = false;
      if (text.length > MAX_CHARS) {
        text = text.slice(0, MAX_CHARS);
        truncated = true;
      }

      let markdown;
      let mode = "fallback";
      try {
        const llm = await organizeWithLLM(text, req);
        if (llm) {
          markdown = llm;
          mode = "llm";
        } else {
          markdown = fallbackOrganize(text, originalname);
        }
      } catch (e) {
        console.error(e);
        markdown =
          fallbackOrganize(text, originalname) +
          `\n\n---\n\n**智能整理出错**：${String(e.message || e)}。已回退为基础分段模式。`;
        mode = "fallback_error";
      }

      if (truncated) {
        markdown += `\n\n> 提示：原文过长，仅将前 ${MAX_CHARS} 字符送交整理。\n`;
      }

      if (markdown) {
        markdown = preprocessMathFencesForApi(fixMermaidMindmapInMarkdown(markdown));
      }

      const cfg = pickLlmConfig(req.body || {}, req);
      res.json({
        markdown,
        mode,
        pages: data.numpages,
        apiKeyReceived: Boolean(cfg.apiKey),
      });
    } catch (e) {
      console.error(e);
      res.status(500).json({ error: String(e.message || e) });
    }
  }
);

const PORT = Number(process.env.PORT) || 3780;
app.listen(PORT, () => {
  console.log(`内容整理器 http://localhost:${PORT}`);
});
