// 進能服組織層級知識庫（3.0–3.9）前端邏輯
// 直接閱讀模式 · 全文即時檢索 · Supabase Postgres 團隊備忘同步（僅使用公開 Publishable Key + RLS）

import { FALLBACK_DECKS } from "./decks-data.js";

const SUPABASE_URL = "https://cowljafosekwvxithwjd.supabase.co";
const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_YP57cbbDJSP7-PvBgtKivA_25uDcp5n";

const sb = window.supabase
  ? window.supabase.createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
    })
  : null;

const HOT_KEYWORDS = [
  "飛書", "SBU", "ERM", "Turning X", "接班", "持股信託", "IV-Curve", "杜邦", "SPV", "ISO 45001", "EHS", "8D", "Dify", "高辦"
];

const NOTE_LABELS = {
  decision: "決策記錄",
  action: "行動項",
  feedback: "團隊回饋",
  question: "待討論問題",
};

const screen = document.getElementById("screen");
const nav = document.getElementById("nav");
const syncStatus = document.getElementById("sync-status");

function buildSearchIndex(decks) {
  return decks.map((d) => ({
    ...d,
    svg_count: d.slides.filter((s) => Boolean(s.figure?.svg)).length,
    slides: d.slides.map((s) => ({
      ...s,
      text: [
        s.stage,
        s.title,
        s.lead,
        ...(s.metrics || []).flatMap((m) => [m.value, m.label]),
        ...(s.points || []).flat(),
        s.callout ? `${s.callout.label} ${s.callout.title} ${s.callout.body}` : "",
        s.figure ? `${s.figure.alt} ${s.figure.caption}` : "",
        s.notes || "",
      ].join(" "),
    })),
  }));
}

const state = {
  decks: buildSearchIndex(FALLBACK_DECKS),
  notes: [],
  supabaseReady: false,
  query: "",
  pillar: "",
  notesOpen: true,
  presentMode: false,
};

const deckMap = new Map(state.decks.map((d) => [d.id, d]));

function escapeHtml(str) {
  return String(str ?? "").replace(/[&<>"']/g, (s) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  }[s]));
}

function highlight(text, query) {
  const safe = escapeHtml(text);
  const q = (query || "").trim();
  if (!q) return safe;
  const escaped = q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return safe.replace(new RegExp(`(${escaped})`, "gi"), "<mark>$1</mark>");
}

function formatDateTime(iso) {
  if (!iso) return "—";
  return new Intl.DateTimeFormat("zh-TW", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Asia/Taipei",
  }).format(new Date(iso));
}

// ================= SUPABASE NOTES SYNC =================
async function loadNotesFromSupabase() {
  if (!sb) return;
  try {
    const { data, error } = await sb
      .from("org_hub_notes")
      .select("id,deck_id,slide_index,category,body,author_label,created_at")
      .order("created_at", { ascending: false })
      .limit(200);
    if (error) throw error;
    state.notes = data || [];
    state.supabaseReady = true;
    if (syncStatus) {
      syncStatus.textContent = `直接閱讀模式 · 同步自 Notion 3.0–3.9（Supabase 已連線 · ${state.notes.length} 則團隊備忘）`;
    }
  } catch (err) {
    state.supabaseReady = false;
    if (syncStatus) {
      syncStatus.textContent = `直接閱讀模式 · 同步自 Notion 3.0–3.9（Supabase 離線預覽模式）`;
    }
  }
}

async function addNoteToSupabase({ deck_id, slide_index, category, body, author_label }) {
  if (!sb) throw new Error("Supabase SDK 未載入");
  const { data, error } = await sb
    .from("org_hub_notes")
    .insert([{ deck_id, slide_index, category, body, author_label, author_email: "" }])
    .select("id,deck_id,slide_index,category,body,author_label,created_at")
    .single();
  if (error) throw error;
  return data;
}

async function deleteNoteFromSupabase(id) {
  if (!sb) throw new Error("Supabase SDK 未載入");
  const { error } = await sb.from("org_hub_notes").delete().eq("id", id);
  if (error) throw error;
}

// ================= SEARCH ENGINE =================
function searchKnowledge(query, pillarFilter) {
  const q = (query || "").trim().toLowerCase();
  const hits = [];
  for (const deck of state.decks) {
    if (pillarFilter && deck.pillar !== pillarFilter) continue;
    if (!q) continue;
    const deckText = [deck.title, deck.subtitle, deck.summary, ...(deck.tags || [])].join(" ").toLowerCase();
    deck.slides.forEach((s, idx) => {
      const hay = `${s.stage} ${s.title} ${s.text}`.toLowerCase();
      if (hay.includes(q) || (idx === 0 && deckText.includes(q))) {
        const pos = s.text.toLowerCase().indexOf(q);
        const snippet = pos >= 0
          ? (pos > 35 ? "…" : "") + s.text.slice(Math.max(0, pos - 35), pos + 95) + "…"
          : s.text.slice(0, 120) + "…";
        hits.push({
          deckId: deck.id,
          pillar: deck.pillar_name,
          deckTitle: deck.title,
          slideIndex: idx + 1,
          stage: s.stage,
          slideTitle: s.title,
          snippet,
        });
      }
    });
  }
  return hits;
}

// ================= VIEWS =================
function renderHome() {
  const totalSlides = state.decks.reduce((acc, d) => acc + d.slides.length, 0);
  const totalSvgs = state.decks.reduce((acc, d) => acc + (d.svg_count || 0), 0);
  const filteredDecks = state.pillar ? state.decks.filter((d) => d.pillar === state.pillar) : state.decks;
  const hits = searchKnowledge(state.query, state.pillar);

  screen.innerHTML = `
    <section class="hero-banner">
      <p class="hero-eyebrow">ACMEPOINT ORGANIZATION KNOWLEDGE HUB · 3.0–3.9 SSOT</p>
      <h1>進能服・組織層級知識庫（3.0–3.9 中後台管理與賦能體系）</h1>
      <p>依麥肯錫金字塔原理完整萃取 Notion《3.0 組織層級》至《3.9 總務行政》，涵蓋 10 份 10 分鐘高階簡報、20 張客製繪製 SVG 視覺圖表、跨模組關鍵字全文搜尋，並串接 Supabase 實現團隊決策備忘即時同步。</p>
      <div class="hero-stats">
        <div class="hero-stat"><strong>${state.decks.length} 份</strong><span>麥肯錫 10 分鐘完整簡報</span></div>
        <div class="hero-stat"><strong>${totalSlides} 頁</strong><span>金字塔結構化簡報投影片</span></div>
        <div class="hero-stat"><strong>${totalSvgs} 張</strong><span>客製繪製架構 SVG 圖表</span></div>
        <div class="hero-stat"><strong>${state.notes.length} 則</strong><span>Supabase 團隊決策備忘</span></div>
      </div>
    </section>

    <section class="search-panel">
      <div class="search-bar-row">
        <input id="global-search" class="search-input" type="search" placeholder="🔍 搜尋關鍵字（例如：飛書、SBU、ERM、Turning X、接班、持股信託、IV-Curve、杜邦、ISO 45001、8D、Dify、高辦…）" value="${escapeHtml(state.query)}" />
        <select id="pillar-filter" class="select-input">
          <option value="">全部組織模組（3.0–3.9）</option>
          ${state.decks.map((d) => `<option value="${d.pillar}" ${state.pillar === d.pillar ? "selected" : ""}>${escapeHtml(d.pillar_name)}</option>`).join("")}
        </select>
        <button id="clear-search-btn" type="button" class="btn">重設</button>
      </div>
      <div class="hot-keywords">
        <span>熱門檢索：</span>
        ${HOT_KEYWORDS.map((kw) => `<button type="button" class="chip ${state.query === kw ? "active" : ""}" data-kw="${escapeHtml(kw)}">${escapeHtml(kw)}</button>`).join("")}
      </div>
      ${state.query.trim() ? `
        <div class="search-hits">
          <div style="font-size:12.5px;font-weight:700;color:#0F766E;">找到 ${hits.length} 筆符合「${escapeHtml(state.query)}」的知識庫內容：</div>
          ${hits.length === 0 ? `<div class="empty-box" style="padding:18px;">查無符合關鍵字的內容，請嘗試其他詞彙。</div>` : hits.map((h) => `
            <div class="hit-card">
              <div>
                <div style="font-size:11px;font-weight:800;color:#0D9488;margin-bottom:2px;">${escapeHtml(h.pillar)} · 第 ${h.slideIndex} 頁（${escapeHtml(h.stage)}）</div>
                <h4>${highlight(h.slideTitle, state.query)}</h4>
                <p>${highlight(h.snippet, state.query)}</p>
              </div>
              <a class="btn primary sm" href="#deck/${h.deckId}/${h.slideIndex}">直達此頁 →</a>
            </div>
          `).join("")}
        </div>
      ` : ""}
    </section>

    <section class="deck-grid">
      ${filteredDecks.map((d) => `
        <article class="deck-card">
          <div>
            <div class="deck-badges">
              <span class="badge">${escapeHtml(d.pillar_name)}</span>
              <span class="badge teal">10 分鐘簡報 · ${d.slides.length} 頁</span>
              <span class="badge amber">${d.svg_count || 0} 張 SVG</span>
            </div>
            <h3>${escapeHtml(d.title)}</h3>
            <p class="subtitle">${escapeHtml(d.subtitle)}</p>
            <p class="summary">${escapeHtml(d.summary)}</p>
            <div class="tag-list">${(d.tags || []).map((t) => `<span class="tag">#${escapeHtml(t)}</span>`).join("")}</div>
          </div>
          <div>
            <div class="deck-meta">
              <span>受眾：${escapeHtml((d.audience || []).join(" / "))}</span>
              <span>更新：${escapeHtml(d.date)}</span>
            </div>
            <a class="btn primary full" href="#deck/${d.id}/1">開啟麥肯錫 10 分鐘簡報 →</a>
          </div>
        </article>
      `).join("")}
    </section>
  `;

  const searchInput = document.getElementById("global-search");
  searchInput.addEventListener("input", (e) => {
    state.query = e.target.value;
    renderHome();
    const el = document.getElementById("global-search");
    if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); }
  });
  document.getElementById("pillar-filter").addEventListener("change", (e) => {
    state.pillar = e.target.value;
    renderHome();
  });
  document.getElementById("clear-search-btn").addEventListener("click", () => {
    state.query = "";
    state.pillar = "";
    renderHome();
  });
  screen.querySelectorAll(".chip[data-kw]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.query = btn.dataset.kw;
      renderHome();
    });
  });
}

function renderDeck(deck, slideNum) {
  const total = deck.slides.length;
  const idx = Math.max(1, Math.min(total, slideNum));
  const slide = deck.slides[idx - 1];
  const slideNotes = state.notes.filter((n) => n.deck_id === deck.id && Number(n.slide_index) === idx);
  const savedAuthor = localStorage.getItem("okh_author_name") || "";

  screen.innerHTML = `
    <div class="deck-header">
      <div>
        <div style="font-size:12px;font-weight:800;color:#0D9488;">${escapeHtml(deck.pillar_name)} · 麥肯錫 10 分鐘完整簡報</div>
        <h1>${escapeHtml(deck.title)}</h1>
      </div>
      <div class="deck-controls">
        <a class="btn sm" href="#home">← 返回知識庫</a>
        <button id="toggle-notes-btn" type="button" class="btn sm">${state.notesOpen ? "隱藏講稿 (N)" : "顯示講稿 (N)"}</button>
        <button id="present-btn" type="button" class="btn teal sm">全螢幕簡報 (F)</button>
        <button id="print-btn" type="button" class="btn sm">列印 / PDF</button>
      </div>
    </div>

    <div class="deck-layout">
      <article class="slide-stage">
        <div class="slide-top-meta">
          <span>${escapeHtml(slide.stage)}</span>
          <span>第 ${idx} / ${total} 頁 · 建議講述 ${slide.seconds || 120} 秒</span>
        </div>
        <h2 class="slide-action-title">${escapeHtml(slide.title)}</h2>
        <p class="slide-lead">${escapeHtml(slide.lead)}</p>

        ${slide.metrics?.length ? `
          <div class="metrics-row">
            ${slide.metrics.map((m) => `
              <div class="metric-box ${escapeHtml(m.tone || "")}">
                <strong>${escapeHtml(m.value)}</strong>
                <span>${escapeHtml(m.label)}</span>
              </div>
            `).join("")}
          </div>
        ` : ""}

        ${slide.figure?.svg ? `
          <figure class="svg-figure">
            <div class="svg-wrap">${slide.figure.svg}</div>
            <figcaption class="svg-caption">${escapeHtml(slide.figure.caption)}</figcaption>
          </figure>
        ` : ""}

        ${slide.points?.length ? `
          <div class="points-grid">
            ${slide.points.map(([k, v]) => `
              <div class="point-card">
                <strong>${escapeHtml(k)}</strong>
                <p>${escapeHtml(v)}</p>
              </div>
            `).join("")}
          </div>
        ` : ""}

        ${slide.callout ? `
          <div class="callout-box">
            <small>${escapeHtml(slide.callout.label)}</small>
            <strong>${escapeHtml(slide.callout.title)}</strong>
            <p>${escapeHtml(slide.callout.body)}</p>
          </div>
        ` : ""}

        <div id="speaker-notes" class="speaker-notes" ${state.notesOpen ? "" : "hidden"}>
          <strong>🎙️ 10 分鐘口頭簡報講稿備忘：</strong>${escapeHtml(slide.notes)}
        </div>

        <div class="slide-nav-bar">
          <a class="btn sm ${idx <= 1 ? "disabled" : ""}" href="${idx > 1 ? `#deck/${deck.id}/${idx - 1}` : `#deck/${deck.id}/1`}">← 上一頁</a>
          <div class="slide-dots">
            ${deck.slides.map((s, i) => `<a class="slide-dot ${i + 1 === idx ? "active" : ""}" href="#deck/${deck.id}/${i + 1}">${i + 1}</a>`).join("")}
          </div>
          <a class="btn primary sm" href="${idx < total ? `#deck/${deck.id}/${idx + 1}` : "#home"}">${idx < total ? "下一頁 →" : "完成返回總覽 ✓"}</a>
        </div>
      </article>

      <aside class="side-panel">
        <h3>📝 本頁團隊備忘（Supabase 同步）</h3>
        <form id="note-form" class="note-form">
          <input id="note-author" class="search-input" type="text" placeholder="您的姓名／職稱（選填，預設：團隊成員）" value="${escapeHtml(savedAuthor)}" style="padding:8px 11px;font-size:13px;" />
          <select id="note-category" class="select-input" style="padding:8px 11px;font-size:13px;">
            <option value="decision">決策記錄</option>
            <option value="action">行動項（Next Action）</option>
            <option value="feedback">團隊回饋</option>
            <option value="question">待討論問題</option>
          </select>
          <textarea id="note-body" class="note-textarea" rows="3" placeholder="記錄對本頁組織制度的決策、行動或補充建議…" required></textarea>
          <button type="submit" class="btn teal sm full">儲存備忘至 Supabase</button>
        </form>

        <div class="note-list">
          ${slideNotes.length === 0 ? `<p style="font-size:12.5px;color:#64748B;margin:4px 0;">本頁尚無團隊備忘，歡迎成為第一位記錄者。</p>` : slideNotes.map((n) => `
            <div class="note-item">
              <div class="note-item-head">
                <span class="badge teal">${escapeHtml(NOTE_LABELS[n.category] || n.category)}</span>
                <button type="button" class="btn sm" data-del-note="${n.id}" style="padding:2px 7px;font-size:11px;">刪除</button>
              </div>
              <div>${escapeHtml(n.body)}</div>
              <div class="note-meta">${escapeHtml(n.author_label)} · ${formatDateTime(n.created_at)}</div>
            </div>
          `).join("")}
        </div>

        ${deck.sources?.length ? `
          <div style="border-top:1px solid #E2E8F0;padding-top:12px;font-size:12px;color:#475569;">
            <strong>原始來源（Notion）：</strong>
            <ul style="margin:6px 0 0;padding-left:18px;">
              ${deck.sources.map((s) => `<li><a href="${escapeHtml(s.url)}" target="_blank" rel="noopener">${escapeHtml(s.label)} ↗</a></li>`).join("")}
            </ul>
          </div>
        ` : ""}
      </aside>
    </div>
  `;

  document.getElementById("toggle-notes-btn").addEventListener("click", () => {
    state.notesOpen = !state.notesOpen;
    document.getElementById("speaker-notes").hidden = !state.notesOpen;
    document.getElementById("toggle-notes-btn").textContent = state.notesOpen ? "隱藏講稿 (N)" : "顯示講稿 (N)";
  });
  document.getElementById("present-btn").addEventListener("click", () => {
    state.presentMode = !state.presentMode;
    document.body.classList.toggle("present-mode", state.presentMode);
  });
  document.getElementById("print-btn").addEventListener("click", () => window.print());

  document.getElementById("note-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const authorLabel = document.getElementById("note-author").value.trim() || "團隊成員";
    localStorage.setItem("okh_author_name", authorLabel);
    const category = document.getElementById("note-category").value;
    const body = document.getElementById("note-body").value.trim();
    if (!body) return;
    try {
      const note = await addNoteToSupabase({ deck_id: deck.id, slide_index: idx, category, body, author_label: authorLabel });
      state.notes.unshift(note);
      if (syncStatus) {
        syncStatus.textContent = `直接閱讀模式 · 同步自 Notion 3.0–3.9（Supabase 已連線 · ${state.notes.length} 則團隊備忘）`;
      }
      renderDeck(deck, idx);
    } catch (err) {
      alert(`儲存備忘失敗：${err.message}`);
    }
  });

  screen.querySelectorAll("[data-del-note]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const id = btn.dataset.delNote;
      try {
        await deleteNoteFromSupabase(id);
        state.notes = state.notes.filter((x) => x.id !== id);
        if (syncStatus) {
          syncStatus.textContent = `直接閱讀模式 · 同步自 Notion 3.0–3.9（Supabase 已連線 · ${state.notes.length} 則團隊備忘）`;
        }
        renderDeck(deck, idx);
      } catch (err) {
        alert(`刪除失敗：${err.message}`);
      }
    });
  });
}

function renderAllNotes() {
  screen.innerHTML = `
    <div class="deck-header">
      <div>
        <div style="font-size:12px;font-weight:800;color:#0D9488;">SUPABASE COLLABORATIVE LOGS</div>
        <h1>組織層級・團隊決策與行動備忘彙整（${state.notes.length} 則）</h1>
      </div>
      <a class="btn sm" href="#home">← 返回知識庫</a>
    </div>
    ${state.notes.length === 0
      ? `<div class="empty-box">目前尚無團隊備忘。請進入任一組織職能簡報右側面板新增決策記錄、行動項或討論問題。</div>`
      : `<div class="search-hits">
          ${state.notes.map((n) => {
            const d = deckMap.get(n.deck_id);
            return `
              <div class="hit-card">
                <div>
                  <div style="display:flex;gap:8px;align-items:center;margin-bottom:4px;">
                    <span class="badge teal">${escapeHtml(NOTE_LABELS[n.category] || n.category)}</span>
                    <span style="font-size:12px;font-weight:700;color:#1E3A5F;">${escapeHtml(d ? d.pillar_name : n.deck_id)} · 第 ${n.slide_index} 頁</span>
                  </div>
                  <p style="color:#0F172A;font-size:13.5px;margin-bottom:4px;">${escapeHtml(n.body)}</p>
                  <div class="note-meta">${escapeHtml(n.author_label)} · ${formatDateTime(n.created_at)}</div>
                </div>
                <a class="btn primary sm" href="#deck/${n.deck_id}/${n.slide_index}">前往該頁 →</a>
              </div>
            `;
          }).join("")}
        </div>`}
  `;
}

// ================= ROUTER =================
function render() {
  const hash = location.hash.slice(1) || "home";

  for (const a of nav.querySelectorAll("a[data-route]")) {
    const r = a.dataset.route;
    const isActive = (r === "home" && (hash === "home" || hash === ""))
      || (r === "notes" && hash === "notes")
      || (hash.startsWith(`deck/${r.replace(".", "-")}`));
    if (isActive) a.setAttribute("aria-current", "page");
    else a.removeAttribute("aria-current");
  }

  if (hash === "notes") {
    renderAllNotes();
  } else if (hash.startsWith("deck/")) {
    const m = hash.match(/^deck\/([a-z0-9-]+)(?:\/(\d+))?$/);
    const deck = m ? deckMap.get(m[1]) : null;
    if (deck) renderDeck(deck, Number(m[2]) || 1);
    else renderHome();
  } else {
    renderHome();
  }
}

window.addEventListener("hashchange", render);

document.addEventListener("keydown", (e) => {
  if (e.altKey || e.ctrlKey || e.metaKey) return;
  if (e.key === "Escape" && state.presentMode) {
    state.presentMode = false;
    document.body.classList.remove("present-mode");
    return;
  }
  if (e.target.closest("input, select, textarea, button, a")) return;
  if (e.key === "/") {
    e.preventDefault();
    if (location.hash && location.hash !== "#home") location.hash = "#home";
    setTimeout(() => document.getElementById("global-search")?.focus(), 40);
    return;
  }
  const m = location.hash.match(/^#deck\/([a-z0-9-]+)\/(\d+)$/);
  if (!m) return;
  const deckObj = deckMap.get(m[1]);
  if (!deckObj) return;
  const cur = Number(m[2]);
  if (e.key === "ArrowRight" && cur < deckObj.slides.length) location.hash = `#deck/${deckObj.id}/${cur + 1}`;
  else if (e.key === "ArrowLeft" && cur > 1) location.hash = `#deck/${deckObj.id}/${cur - 1}`;
  else if (e.key.toLowerCase() === "n") {
    state.notesOpen = !state.notesOpen;
    const el = document.getElementById("speaker-notes");
    if (el) el.hidden = !state.notesOpen;
  } else if (e.key.toLowerCase() === "f") {
    state.presentMode = !state.presentMode;
    document.body.classList.toggle("present-mode", state.presentMode);
  }
});

// Render immediately from bundled decks, then hydrate Supabase team notes
render();
loadNotesFromSupabase().then(() => render());
