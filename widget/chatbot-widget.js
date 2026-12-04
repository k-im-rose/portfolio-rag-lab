/* 포트폴리오 챗봇 위젯 (프레임워크 없음). 답변 공급자(provider)를 바꿔 끼우는 구조다.
 *  - provider = mockProvider : 테스트용 가짜 답변. 화면에 '테스트 화면' 표시가 항상 붙고 실제 서비스가 아니다.
 *  - 실제 provider(서버 모델 연결 후): async ask(question, history) → { text, sources:[{label,url}], followups:[] }
 * 대화는 메모리에만 있고 저장하지 않는다(창 크기 변경·확대/축소 중에는 유지, 새로고침하면 사라짐). */
(function () {
  const ICONS = {
    chat: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z"/></svg>',
    expand: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M14 4h6v6M10 20H4v-6M20 4l-7 7M4 20l7-7"/></svg>',
    shrink: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M20 10h-6V4M4 14h6v6M14 10l7-7M3 21l7-7"/></svg>',
    close: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>',
    summary: '<svg width="20" height="20" viewBox="0 0 24 24" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.7\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M9 13h6M9 17h6"/></svg>',
    strength: '<svg width="20" height="20" viewBox="0 0 24 24" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.7\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z"/></svg>',
    solve: '<svg width="20" height="20" viewBox="0 0 24 24" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.7\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0 0 12 3z"/></svg>',
    team: '<svg width="20" height="20" viewBox="0 0 24 24" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.7\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0M16 4.5a3.5 3.5 0 0 1 0 7M18 14a6 6 0 0 1 3.5 6"/></svg>',
    ai: '<svg width="20" height="20" viewBox="0 0 24 24" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.7\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><rect x="6" y="6" width="12" height="12" rx="2"/><path d="M9 2v4M15 2v4M9 18v4M15 18v4M2 9h4M2 15h4M18 9h4M18 15h4"/></svg>',
    future: '<svg width="20" height="20" viewBox="0 0 24 24" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.7\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><circle cx="12" cy="12" r="9"/><path d="M15.5 8.5l-2 5-5 2 2-5z"/></svg>',
    send: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19V5M5 12l7-7 7 7"/></svg>',
  };
  // 추천 질문: 승인되어 공개된 자료(사이트 본문 + 승인된 보충 자료)에서 답할 수 있는 주제만 둔다.
  const SUGGESTED = [
    { icon: "summary", q: "주요 경력과 경험을 요약해 주세요." },
    { icon: "strength", q: "어떤 강점을 가진 사람인가요?" },
    { icon: "solve", q: "문제를 해결한 경험이 궁금해요." },
    { icon: "team", q: "어떤 방식으로 일하고 협업하나요?" },
    { icon: "ai", q: "AI를 활용해 어떤 프로젝트를 했나요?" },
    { icon: "future", q: "앞으로 어떤 일을 하고 싶어 하나요?" },
  ];
  const FOLLOWUPS = ["관련 자료의 출처를 알려 주세요", "다른 프로젝트도 알려 주세요"];

  // 테스트용 공급자: 실제 경력 내용을 만들어 내지 않는다. 화면 흐름(로딩·답변·출처·후속 질문) 확인 전용.
  const mockProvider = {
    mode: "test",
    async ask(question) {
      if (mockLimit === "daily_limit") throw friendly("daily_limit", "오늘 준비한 답변 횟수를 모두 사용했어요. 내일 다시 질문해 주세요. 그동안은 포트폴리오 본문(https://k-im-rose.github.io)에서 직접 확인하실 수 있어요. (테스트 화면)");
      await new Promise((r) => setTimeout(r, 700));
      return {
        text: "[테스트 응답] 실제 답변이 아닙니다. 서버 모델이 연결되면 이 자리에 공개된 포트폴리오 자료에 근거한 답변이 표시됩니다.\n질문: " + question,
        sources: [{ label: "출처 예시 (테스트)", url: "https://k-im-rose.github.io/" }],
        followups: FOLLOWUPS,
      };
    },
  };

  // 한도 도달 등 서버가 준 안내 문구를 그대로 보여 주기 위한 오류 형태: err.code, err.message(사용자용 문구)
  const friendly = (code, message) => Object.assign(new Error(message), { code });
  // 테스트용: 주소에 ?mock=daily_limit 를 붙이면 일일 한도 도달 화면을 확인할 수 있다.
  const mockLimit = new URLSearchParams(location.search).get("mock");

  // 실제 공급자(서버 모델 연결 후 사용, 아직 사이트에 연결하지 않음).
  // retrieve(question, history) → { ids: ["PF-003", ...], weak: boolean } : 브라우저 임베딩 검색 결과의 청크 ID만 서버로 보낸다(청크 원문·시스템 프롬프트는 보내지 않음).
  function relayProvider({ endpoint, retrieve, mode = "live" }) {
    return {
      mode, // "test"면 '테스트 화면' 띠가 붙는다(가짜 Worker로 시험할 때)
      async ask(question, history) {
        const { ids, weak } = await retrieve(question, history);
        let res;
        try { res = await fetch(endpoint, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ question, history, ids, weak }) }); }
        catch { throw friendly("network", "네트워크 연결을 확인하고 다시 시도해 주세요."); }
        const j = await res.json().catch(() => ({}));
        if (!res.ok) throw friendly(j.error || "busy", j.message || "지금은 답변을 가져오지 못했어요. 잠시 후 다시 시도해 주세요.");
        // 후속 질문: 아직 묻지 않은 추천 질문 2개
        const asked = new Set(history.filter((m) => m.role === "user").map((m) => m.content).concat(question));
        const followups = SUGGESTED.map((x) => x.q).filter((x) => !asked.has(x)).slice(0, 2);
        return { text: j.text, sources: (j.sources || []).map((x) => ({ label: x.label, url: x.url })), followups };
      },
    };
  }

  function el(tag, cls, html) { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; }

  window.PortfolioChat = function init(opts) {
    const provider = opts.provider || mockProvider;
    const isTest = provider.mode === "test";
    const history = [];
    let busy = false;
    const root = el("div", "pfw"); root.dataset.open = "false"; root.dataset.expanded = "false";
    const launch = el("button", "pfw-launch", ICONS.chat + "<span>AI에게 물어보기</span>");
    launch.type = "button"; launch.setAttribute("aria-haspopup", "dialog");
    const panel = el("section", "pfw-panel"); panel.setAttribute("role", "dialog"); panel.setAttribute("aria-label", "김민지에 대해 물어보세요");
    const head = el("div", "pfw-head");
    head.append(el("div", "pfw-title", "김민지에 대해 물어보세요"));
    const expandBtn = el("button", "pfw-icon pfw-expand", ICONS.expand); expandBtn.type = "button"; expandBtn.setAttribute("aria-label", "크게 보기");
    const closeBtn = el("button", "pfw-icon", ICONS.close); closeBtn.type = "button"; closeBtn.setAttribute("aria-label", "닫기");
    head.append(expandBtn, closeBtn);
    panel.append(head);
    if (isTest) panel.append(el("p", "pfw-mode", "테스트 화면 — 실제 서비스가 아니며 답변은 가짜입니다"));
    const body = el("div", "pfw-body"); body.setAttribute("aria-live", "polite");
    const hello = el("div");
    const cards = el("div", "pfw-cards");
    SUGGESTED.forEach((s) => { const b = el("button", "pfw-card", ICONS[s.icon] + "<span></span>"); b.type = "button"; b.lastChild.textContent = s.q; b.onclick = () => send(s.q); cards.append(b); });
    hello.append(cards); body.append(hello);
    const foot = el("div", "pfw-foot");
    foot.append(el("p", "pfw-note", "AI가 공개 경력 자료를 바탕으로 답변합니다. 답변에 오류가 있을 수 있습니다."));
    const form = el("form", "pfw-form");
    const input = el("textarea", "pfw-input"); input.rows = 1; input.placeholder = "질문을 입력하세요"; input.setAttribute("aria-label", "질문 입력"); input.maxLength = 300;
    const sendBtn = el("button", "pfw-send", ICONS.send); sendBtn.setAttribute("aria-label", "보내기"); sendBtn.type = "submit"; sendBtn.disabled = true;
    form.append(input, sendBtn); foot.append(form);
    panel.append(body, foot); root.append(launch, panel); (opts.mount || document.body).append(root); document.body.classList.add("pfw-on");

    // 열 때 입력창에 자동 포커스하지 않는다(모바일 키보드 자동 표시 방지). 키보드·스크린 리더 사용자를 위해 포커스는 대화창 자체로 옮긴다.
    panel.tabIndex = -1;
    function setOpen(v) { root.dataset.open = String(v); if (v) { panel.focus({ preventScroll: true }); } else { launch.focus(); } }
    function addMsg(role, text) { const m = el("div", "pfw-msg " + role + (role === "bot" && isTest ? " test" : "")); m.textContent = text; body.append(m); body.scrollTop = body.scrollHeight; return m; }
    async function send(q) {
      q = (q || "").trim(); if (!q || busy) return;
      busy = true; sendBtn.disabled = true; hello.remove(); body.querySelectorAll(".pfw-follow").forEach((n) => n.remove());
      addMsg("user", q); input.value = ""; input.style.height = "auto";
      const wait = addMsg("bot", ""); wait.classList.add("pfw-dots");
      try {
        const r = await provider.ask(q, history.slice());
        wait.classList.remove("pfw-dots"); wait.textContent = r.text;
        if (r.sources && r.sources.length) { const s = el("div", "pfw-src"); r.sources.forEach((x) => { const a = el("a"); a.href = x.url; a.target = "_blank"; a.rel = "noopener"; a.textContent = x.label; s.append(a); }); wait.append(s); }
        history.push({ role: "user", content: q }, { role: "assistant", content: r.text });
        if (r.followups && r.followups.length) { const f = el("div", "pfw-follow"); r.followups.forEach((t) => { const b = el("button", null); b.type = "button"; b.textContent = t; b.onclick = () => send(t); f.append(b); }); body.append(f); }
      } catch (e) {
        wait.classList.remove("pfw-dots"); wait.textContent = e && e.code ? e.message : "지금은 답변을 가져오지 못했어요. 잠시 후 다시 시도해 주세요.";
      }
      busy = false; sendBtn.disabled = !input.value.trim(); body.scrollTop = body.scrollHeight;
    }
    launch.onclick = () => setOpen(true);
    closeBtn.onclick = () => setOpen(false);
    expandBtn.onclick = () => { const x = root.dataset.expanded !== "true"; root.dataset.expanded = String(x); expandBtn.innerHTML = x ? ICONS.shrink : ICONS.expand; expandBtn.setAttribute("aria-label", x ? "작게 보기" : "크게 보기"); };
    form.onsubmit = (e) => { e.preventDefault(); send(input.value); };
    input.oninput = () => { sendBtn.disabled = busy || !input.value.trim(); input.style.height = "auto"; input.style.height = Math.min(input.scrollHeight, 120) + "px"; };
    input.onkeydown = (e) => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(input.value); } };
    root.addEventListener("keydown", (e) => { if (e.key === "Escape" && root.dataset.open === "true") setOpen(false); });
    return { open: () => setOpen(true) };
  };
  window.PortfolioChat.mockProvider = mockProvider;
  window.PortfolioChat.relayProvider = relayProvider;
})();
