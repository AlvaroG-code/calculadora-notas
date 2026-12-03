/* GradeOS — calculadora de notas por Resultados de Aprendizaje (RA), persistente en localStorage */
(() => {
  "use strict";

  const STORAGE_KEY = "gradeos.v2";
  const LEGACY_KEY = "gradeos.v1";
  const ACCENTS = ["#22d3ee", "#a78bfa", "#4ade80", "#f472b6", "#fbbf24", "#60a5fa", "#fb923c", "#2dd4bf"];
  const DEFAULT_SUBJECTS = [
    "Redes",
    "Implantación de Sistemas",
    "Bases de Datos",
    "Lenguaje de Marcas",
    "Fundamentos de Hardware",
  ];
  const TYPES = ["parcial", "tarea", "final"];

  const uid = () => Math.random().toString(36).slice(2, 10);

  const newItem = (name, type, weight) => ({ id: uid(), name, type, weight, grade: null });
  const newRA = (n, weight) => ({
    id: uid(), name: `RA${n}`, desc: "", weight,
    items: [newItem("Parcial", "parcial", 60), newItem("Tareas y prácticas", "tarea", 40)],
  });
  const newSubject = (name, i) => ({
    id: uid(), name, accent: ACCENTS[i % ACCENTS.length],
    pass: 5, minExam: null, requireAll: true,
    ras: [newRA(1, 34), newRA(2, 33), newRA(3, 33)],
  });

  // ---------- Estado y persistencia ----------
  let state = load();

  function load() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const data = JSON.parse(raw);
        if (data && Array.isArray(data.subjects) && data.subjects.length) return sanitize(data);
      }
      const legacy = localStorage.getItem(LEGACY_KEY); // migración desde la versión sin RA
      if (legacy) {
        const data = JSON.parse(legacy);
        if (data && Array.isArray(data.subjects) && data.subjects.length) return sanitize(data);
      }
    } catch (e) { /* almacenamiento no disponible o corrupto */ }
    const subjects = DEFAULT_SUBJECTS.map(newSubject);
    return { subjects, active: subjects[0].id };
  }

  function sanitizeItem(it) {
    return {
      id: String(it.id || uid()),
      name: String(it.name || ""),
      type: TYPES.includes(it.type) ? it.type : "tarea",
      weight: isNum(it.weight) ? Math.max(0, +it.weight) : 0,
      grade: isNum(it.grade) ? +it.grade : null,
    };
  }

  function sanitize(data) {
    const subjects = data.subjects.map((s, i) => {
      // Formato antiguo: lista plana de pruebas -> un único RA al 100 %
      let ras = Array.isArray(s.ras) ? s.ras : [{ name: "RA1", weight: 100, items: s.items || [] }];
      ras = ras.map((ra, j) => ({
        id: String(ra.id || uid()),
        name: String(ra.name || `RA${j + 1}`),
        desc: String(ra.desc || ""),
        weight: isNum(ra.weight) ? Math.max(0, +ra.weight) : 0,
        items: (Array.isArray(ra.items) ? ra.items : []).map(sanitizeItem),
      }));
      if (!ras.length) ras = [newRA(1, 100)];
      return {
        id: String(s.id || uid()),
        name: String(s.name || "Asignatura"),
        accent: s.accent || ACCENTS[i % ACCENTS.length],
        pass: isNum(s.pass) ? +s.pass : 5,
        minExam: isNum(s.minExam) ? +s.minExam : null,
        requireAll: s.requireAll !== false,
        ras,
      };
    });
    const active = subjects.some((s) => s.id === data.active) ? data.active : subjects[0].id;
    return { subjects, active };
  }

  let saveTimer;
  function save() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      const ind = document.getElementById("saved-indicator");
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
        ind.textContent = "● guardado en localStorage";
        ind.className = "mono small ok";
      } catch (e) {
        ind.textContent = "● no se pudo guardar (almacenamiento bloqueado)";
        ind.className = "mono small bad";
      }
    }, 150);
  }

  function isNum(v) { return v !== null && v !== "" && v !== undefined && !Number.isNaN(+v); }
  const fmt = (n, d = 2) => (n === null || n === undefined || !Number.isFinite(n) ? "—" : (+n.toFixed(d)).toString().replace(".", ","));
  const clamp = (n, a, b) => Math.min(b, Math.max(a, n));
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const activeSubject = () => state.subjects.find((s) => s.id === state.active);
  const needTxt = (n) => (n === null ? "—" : n <= 0 ? "0" : n > 10 ? ">10" : fmt(n));
  const needCls = (n) => (n === null ? "muted" : n > 10 ? "bad" : n > 7 ? "warn" : "ok");

  // ---------- Cálculo ----------
  // Nota de un RA = media ponderada de sus pruebas (pesos dentro del RA).
  function computeRA(ra, sub) {
    const items = ra.items.filter((it) => it.weight > 0);
    const total = items.reduce((a, it) => a + it.weight, 0);
    const r = {
      total, acc: 0, doneW: 0, pendW: 0, done: 0, pending: 0, current: null, final: null,
      projected: null, needed: null, minFails: [], status: "empty", share: 0, finalPendW: 0,
    };
    if (total <= 0) return r;
    for (const it of items) {
      const w = it.weight / total;
      if (it.grade !== null) { r.acc += clamp(it.grade, 0, 10) * w; r.doneW += w; r.done++; }
      else { r.pendW += w; r.pending++; if (it.type === "final") r.finalPendW += w; }
    }
    if (r.doneW > 0) r.current = r.acc / r.doneW;
    if (r.pending === 0) r.final = r.acc;
    r.projected = r.pending === 0 ? r.acc : r.current !== null ? r.acc + r.current * r.pendW : null;
    if (r.pendW > 0) r.needed = (sub.pass - r.acc) / r.pendW;
    if (sub.minExam !== null) r.minFails = items.filter((it) => it.type !== "tarea" && it.grade !== null && it.grade < sub.minExam);

    if (r.minFails.length) r.status = "failed";
    else if (r.done === 0) r.status = "empty";
    else if (r.pending === 0) r.status = r.final >= sub.pass ? "passed" : "failed";
    else if (r.acc >= sub.pass) r.status = "passed";
    else if (r.needed > 10) r.status = "failed";
    else r.status = "progress";
    return r;
  }

  // Nota de la asignatura = media ponderada de los RA (pesos de cada RA).
  function compute(sub) {
    const raTotal = sub.ras.reduce((a, ra) => a + (ra.weight > 0 ? ra.weight : 0), 0);
    const r = {
      raTotal, acc: 0, doneW: 0, pendW: 0, done: 0, current: null, projected: null, final: null,
      needed: null, neededFinal: null, finalAssumption: null, status: "empty",
      ra: {}, raCount: 0, raPassed: 0, raFailed: [], raEmpty: [], minFails: [],
    };
    for (const ra of sub.ras) r.ra[ra.id] = computeRA(ra, sub);
    if (raTotal <= 0) return r;

    let finalW = 0;
    for (const ra of sub.ras) {
      if (!(ra.weight > 0)) continue;
      const rr = r.ra[ra.id];
      const w = ra.weight / raTotal;
      rr.share = w;
      r.raCount++;
      if (rr.total <= 0) { r.pendW += w; r.raEmpty.push(ra); continue; }
      r.acc += w * rr.acc;
      r.doneW += w * rr.doneW;
      r.pendW += w * rr.pendW;
      finalW += w * rr.finalPendW;
      r.done += rr.done;
      r.minFails.push(...rr.minFails);
      if (rr.status === "passed") r.raPassed++;
      if (rr.status === "failed") r.raFailed.push(ra);
    }

    if (r.doneW > 0) r.current = r.acc / r.doneW;
    if (r.pendW < 1e-9) { r.pendW = 0; r.final = r.acc; }
    if (r.pendW > 0) r.needed = (sub.pass - r.acc) / r.pendW;

    // Nota prevista: cada RA mantiene su media (o la media general si aún no tiene notas)
    if (r.final !== null) r.projected = r.final;
    else if (r.current !== null) {
      r.projected = sub.ras.reduce((a, ra) => {
        const rr = r.ra[ra.id];
        return rr.share ? a + rr.share * (rr.total > 0 ? rr.projected ?? r.current : r.current) : a;
      }, 0);
    }

    // Nota necesaria en los exámenes finales pendientes
    if (finalW > 1e-9) {
      const otherPendW = r.pendW - finalW;
      let assumed = 0;
      if (otherPendW > 1e-9) { assumed = r.current !== null ? r.current : sub.pass; r.finalAssumption = assumed; }
      r.neededFinal = (sub.pass - r.acc - assumed * otherPendW) / finalW;
      if (sub.minExam !== null) r.neededFinal = Math.max(r.neededFinal, sub.minExam);
    }

    const allPassed = r.raPassed === r.raCount;
    if (r.done === 0) r.status = "empty";
    else if (r.final !== null) r.status = r.final >= sub.pass && !r.minFails.length && (!sub.requireAll || allPassed) ? "pass" : "fail";
    else if (sub.requireAll && r.raFailed.length) r.status = "rafail";
    else if (r.minFails.length) r.status = "fail";
    else if (r.acc >= sub.pass && (!sub.requireAll || allPassed)) r.status = "secured";
    else if (r.needed > 10) r.status = "impossible";
    else if (r.needed > 7 || (sub.requireAll && Object.values(r.ra).some((x) => x.share && x.needed > 7))) r.status = "risk";
    else r.status = "ontrack";
    return r;
  }

  // Resultado si sacas "v" en todo lo pendiente
  function simulate(sub, r, v) {
    const f = r.acc + v * r.pendW;
    let ok = f >= sub.pass && !r.minFails.length && (sub.minExam === null || v >= sub.minExam);
    if (ok && sub.requireAll) {
      ok = sub.ras.every((ra) => {
        const rr = r.ra[ra.id];
        if (!rr.share) return true;
        const raGrade = rr.total > 0 ? rr.acc + v * rr.pendW : v;
        return raGrade >= sub.pass;
      });
    }
    return { f, ok };
  }

  const STATUS = {
    empty: ["sin notas", "info"],
    pass: ["aprobada", "ok"],
    fail: ["suspensa", "bad"],
    rafail: ["RA no superado", "bad"],
    secured: ["aprobado asegurado", "ok"],
    impossible: ["no alcanzable", "bad"],
    risk: ["en riesgo", "warn"],
    ontrack: ["en curso", "ok"],
  };
  const RA_STATUS = {
    empty: ["pendiente", "info"],
    passed: ["superado", "ok"],
    failed: ["no superado", "bad"],
    progress: ["en curso", "warn"],
  };
  const gradeClass = (n, pass) => (n === null ? "muted" : n >= pass ? "ok" : n >= pass - 1 ? "warn" : "bad");

  // ---------- Render: dashboard ----------
  function renderOverview() {
    const results = state.subjects.map((s) => ({ s, r: compute(s) }));
    const withData = results.filter(({ r }) => r.projected !== null);
    const avg = withData.length ? withData.reduce((a, { r }) => a + r.projected, 0) / withData.length : null;
    const passing = results.filter(({ r }) => ["pass", "secured", "ontrack"].includes(r.status)).length;
    const risk = results.filter(({ r }) => ["risk", "impossible", "fail", "rafail"].includes(r.status)).length;
    const raTot = results.reduce((a, { r }) => a + r.raCount, 0);
    const raOk = results.reduce((a, { r }) => a + r.raPassed, 0);

    document.getElementById("global-stats").innerHTML = `
      <div class="stat"><div class="stat-label">media prevista</div>
        <div class="stat-value ${gradeClass(avg, 5)}">${fmt(avg)}</div>
        <div class="stat-hint">${withData.length}/${results.length} asignaturas con notas</div></div>
      <div class="stat"><div class="stat-label">RA superados</div>
        <div class="stat-value info">${raOk}<span class="muted" style="font-size:16px">/${raTot}</span></div>
        <div class="bar"><span style="width:${raTot ? (raOk / raTot) * 100 : 0}%"></span></div></div>
      <div class="stat"><div class="stat-label">en buen camino</div>
        <div class="stat-value ok">${passing}<span class="muted" style="font-size:16px">/${results.length}</span></div>
        <div class="stat-hint">aprobadas o en curso</div></div>
      <div class="stat"><div class="stat-label">en riesgo</div>
        <div class="stat-value ${risk ? "bad" : "muted"}">${risk}</div>
        <div class="stat-hint">RA no superado, suspensa o &gt;7 necesario</div></div>`;

    document.getElementById("subject-cards").innerHTML = results.map(({ s, r }) => {
      const [label, cls] = STATUS[r.status];
      const shown = r.final ?? r.current;
      const dots = s.ras.filter((ra) => ra.weight > 0).map((ra) => {
        const st = r.ra[ra.id].status;
        return `<i class="dot ${RA_STATUS[st][1]}" title="${esc(ra.name)}: ${RA_STATUS[st][0]}"></i>`;
      }).join("");
      return `
        <button class="s-card ${s.id === state.active ? "active" : ""}" data-id="${s.id}" style="--accent:${s.accent}">
          <div class="s-card-top"><span class="s-card-name">${esc(s.name)}</span><span class="badge ${cls}">${label}</span></div>
          <div class="s-card-grade ${gradeClass(shown, s.pass)}">${fmt(shown)}</div>
          <div class="s-card-meta">RA ${r.raPassed}/${r.raCount} superados</div>
          <div class="dots">${dots}</div>
        </button>`;
    }).join("");
  }

  // ---------- Render: pestañas y panel ----------
  function renderTabs() {
    document.getElementById("tabs").innerHTML = state.subjects.map((s) =>
      `<button class="tab ${s.id === state.active ? "active" : ""}" role="tab" aria-selected="${s.id === state.active}" data-id="${s.id}" style="--accent:${s.accent}">${esc(s.name)}</button>`
    ).join("") + `<button class="tab add" id="add-subject">+ asignatura</button>`;
  }

  function raBlock(ra) {
    return `
      <div class="ra" data-ra="${ra.id}">
        <div class="ra-head">
          <input class="in ra-name mono" value="${esc(ra.name)}" aria-label="Nombre del RA">
          <input class="in ra-desc" value="${esc(ra.desc)}" placeholder="Descripción del RA (opcional)" aria-label="Descripción del RA">
          <div class="ra-weight-wrap" title="Peso del RA en la nota de la asignatura">
            <span class="mono muted small">peso</span>
            <div class="suffix"><input class="in mono ra-weight" type="number" min="0" max="100" step="0.5" value="${ra.weight}" aria-label="Peso del RA"><span>%</span></div>
          </div>
          <div class="ra-score"><span class="ra-grade mono">—</span><span class="badge ra-badge info">pendiente</span></div>
          <button class="icon-btn del-ra" title="Eliminar RA" aria-label="Eliminar RA">✕</button>
        </div>
        <div class="table-wrap">
          <table>
            <thead><tr><th>Prueba</th><th>Tipo</th><th>Peso en el RA</th><th>Nota (0–10)</th><th>Aporta</th><th></th></tr></thead>
            <tbody class="rows"></tbody>
            <tfoot><tr><td colspan="2">NOTA DEL RA</td><td class="t-w">—</td><td class="t-g">—</td><td class="t-c">—</td><td></td></tr></tfoot>
          </table>
        </div>
        <div class="ra-foot">
          <div class="ra-adds">
            <button class="btn small-btn" data-add="parcial">+ parcial</button>
            <button class="btn small-btn" data-add="tarea">+ tarea</button>
            <button class="btn small-btn" data-add="final">+ examen final</button>
          </div>
          <span class="ra-need mono small"></span>
        </div>
      </div>`;
  }

  function renderPanel() {
    const s = activeSubject();
    const panel = document.getElementById("panel");
    panel.style.setProperty("--accent", s.accent);
    panel.innerHTML = `
      <div class="panel-head">
        <input class="title-input" id="subj-name" value="${esc(s.name)}" aria-label="Nombre de la asignatura">
        <div class="settings">
          <div class="field"><label for="subj-pass">nota para aprobar</label>
            <input class="in mono" id="subj-pass" type="number" min="0" max="10" step="0.1" value="${s.pass}"></div>
          <div class="field"><label for="subj-min">mín. en exámenes</label>
            <input class="in mono" id="subj-min" type="number" min="0" max="10" step="0.1" placeholder="no" value="${s.minExam ?? ""}"></div>
          <label class="check"><input type="checkbox" id="subj-req" ${s.requireAll ? "checked" : ""}><span>exigir todos los RA superados</span></label>
        </div>
      </div>

      <div class="section-head">
        <h2><span class="hash">#</span> resultados de aprendizaje <span class="mono small" id="ra-total"></span></h2>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <button class="btn ghost" id="equal-ra">repartir pesos por igual</button>
          <button class="btn primary" id="add-ra">+ RA</button>
        </div>
      </div>
      <div class="ra-list" id="ra-list">${s.ras.map(raBlock).join("")}</div>

      <div class="row-actions">
        <span></span>
        <button class="btn ghost" id="clear-grades">limpiar notas</button>
      </div>

      <h2 style="margin-bottom:12px"><span class="hash">#</span> resultado de la asignatura</h2>
      <div class="results" id="results"></div>
      <div class="alerts" id="alerts"></div>
      <div class="sim" id="sim"></div>

      <div class="panel-foot"><button class="btn danger" id="del-subject">eliminar asignatura</button></div>`;

    const tpl = document.getElementById("tpl-row");
    for (const ra of s.ras) {
      const tbody = panel.querySelector(`.ra[data-ra="${ra.id}"] .rows`);
      for (const it of ra.items) {
        const tr = tpl.content.firstElementChild.cloneNode(true);
        tr.dataset.id = it.id;
        tr.querySelector(".in-name").value = it.name;
        tr.querySelector(".in-type").value = it.type;
        tr.querySelector(".in-weight").value = it.weight;
        tr.querySelector(".in-grade").value = it.grade ?? "";
        tbody.appendChild(tr);
      }
    }
    updateComputed();
  }

  function updateComputed() {
    const s = activeSubject();
    const r = compute(s);
    const panel = document.getElementById("panel");

    // Totales de pesos de RA
    const okTotal = Math.abs(r.raTotal - 100) < 0.01;
    panel.querySelector("#ra-total").innerHTML = `· <span class="${okTotal ? "ok" : "warn"}">${fmt(r.raTotal, 1)}%</span>`;

    // Cada RA
    for (const ra of s.ras) {
      const el = panel.querySelector(`.ra[data-ra="${ra.id}"]`);
      if (!el) continue;
      const rr = r.ra[ra.id];
      for (const tr of el.querySelectorAll(".rows tr")) {
        const it = ra.items.find((x) => x.id === tr.dataset.id);
        if (!it) continue;
        tr.querySelector(".contrib").textContent = it.grade !== null && rr.total > 0 ? `+${fmt((clamp(it.grade, 0, 10) * it.weight) / rr.total)}` : "—";
        tr.querySelector(".in-grade").classList.toggle("invalid", it.grade !== null && (it.grade < 0 || it.grade > 10));
      }
      el.querySelector(".t-w").innerHTML = `<span class="${Math.abs(rr.total - 100) < 0.01 ? "ok" : "warn"}">${fmt(rr.total, 1)}%</span>`;
      const shown = rr.final ?? rr.current;
      el.querySelector(".t-g").innerHTML = `<span class="${gradeClass(shown, s.pass)}">${fmt(shown)}</span>`;
      el.querySelector(".t-c").textContent = fmt(rr.acc);
      el.querySelector(".ra-grade").textContent = fmt(shown);
      el.querySelector(".ra-grade").className = `ra-grade mono ${gradeClass(shown, s.pass)}`;
      const [lbl, cls] = RA_STATUS[rr.status];
      const badge = el.querySelector(".ra-badge");
      badge.textContent = lbl;
      badge.className = `badge ra-badge ${cls}`;
      el.classList.toggle("is-passed", rr.status === "passed");
      el.classList.toggle("is-failed", rr.status === "failed");

      let need = "";
      if (rr.total <= 0) need = `<span class="muted">añade pruebas a este RA</span>`;
      else if (rr.minFails.length) need = `<span class="bad">examen por debajo del mínimo (${fmt(s.minExam)})</span>`;
      else if (rr.pending === 0) need = `<span class="muted">RA cerrado · pesa ${fmt(rr.share * 100, 1)}% de la nota</span>`;
      else if (rr.acc >= s.pass) need = `<span class="ok">superado aunque saques 0 en lo pendiente</span>`;
      else need = `necesitas <b class="${needCls(rr.needed)}">${needTxt(rr.needed)}</b> de media en lo pendiente (${fmt(rr.pendW * 100, 0)}% del RA)`;
      el.querySelector(".ra-need").innerHTML = need;
    }

    // Tarjetas de resultado
    const [label, cls] = STATUS[r.status];
    panel.querySelector("#results").innerHTML = `
      <div class="result"><div class="stat-label">media actual</div>
        <div class="stat-value ${gradeClass(r.current, s.pass)}">${fmt(r.current)}</div>
        <div class="stat-hint">sobre lo evaluado (${fmt(r.doneW * 100, 0)}%)</div></div>
      <div class="result"><div class="stat-label">RA superados</div>
        <div class="stat-value ${r.raFailed.length ? "bad" : "info"}">${r.raPassed}<span class="muted" style="font-size:15px"> / ${r.raCount}</span></div>
        <div class="bar"><span style="width:${r.raCount ? (r.raPassed / r.raCount) * 100 : 0}%"></span></div></div>
      <div class="result"><div class="stat-label">puntos acumulados</div>
        <div class="stat-value info">${fmt(r.acc)}<span class="muted" style="font-size:15px"> / 10</span></div>
        <div class="bar"><span style="width:${r.acc * 10}%"></span></div></div>
      <div class="result"><div class="stat-label">${r.final === null ? "nota prevista" : "nota final"}</div>
        <div class="stat-value ${gradeClass(r.projected, s.pass)}">${fmt(r.projected)}</div>
        <div class="stat-hint"><span class="badge ${cls}">${label}</span></div></div>
      <div class="result highlight"><div class="stat-label">necesitas en el final</div>
        <div class="stat-value ${needCls(r.neededFinal)}">${needTxt(r.neededFinal)}</div>
        <div class="stat-hint">${r.neededFinal === null ? "no hay examen final pendiente" : "para llegar a un " + fmt(s.pass) + " de media"}</div></div>
      <div class="result"><div class="stat-label">media en lo pendiente</div>
        <div class="stat-value ${needCls(r.needed)}">${needTxt(r.needed)}</div>
        <div class="stat-hint">${r.pendW > 0 ? `queda el ${fmt(r.pendW * 100, 0)}% de la nota` : "no queda nada pendiente"}</div></div>`;

    // Avisos
    const alerts = [];
    if (r.raTotal > 0 && !okTotal)
      alerts.push(["warn", "PESOS RA", `Los RA suman ${fmt(r.raTotal, 1)}% en vez de 100%. Se reparten proporcionalmente para calcular.`]);
    if (r.raTotal <= 0) alerts.push(["warn", "PESOS RA", "Pon el peso de cada RA en la nota de la asignatura."]);
    for (const ra of s.ras) {
      const rr = r.ra[ra.id];
      if (rr.total > 0 && Math.abs(rr.total - 100) >= 0.01)
        alerts.push(["warn", esc(ra.name), `Las pruebas de este RA suman ${fmt(rr.total, 1)}% en vez de 100%. Se reparten proporcionalmente.`]);
    }
    if (s.requireAll && r.raFailed.length)
      alerts.push(["bad", "RA", `No superado${r.raFailed.length > 1 ? "s" : ""}: ${r.raFailed.map((x) => esc(x.name)).join(", ")}. Con "exigir todos los RA" la asignatura no se aprueba hasta recuperarlo${r.raFailed.length > 1 ? "s" : ""}.`]);
    if (r.finalAssumption !== null)
      alerts.push(["info", "SUPUESTO", `Para calcular el final se asume que en el resto de pruebas pendientes sacas ${fmt(r.finalAssumption)} (${r.current !== null ? "tu media actual" : "la nota de aprobado"}).`]);
    if (r.neededFinal !== null && s.requireAll)
      alerts.push(["info", "OJO", "La nota del final es para la media global; además cada RA debe llegar al aprobado (mira lo que necesitas en cada RA)."]);
    for (const it of r.minFails)
      alerts.push(["bad", "NO COMPENSA", `"${esc(it.name || "Examen")}" tiene un ${fmt(it.grade)}, por debajo del mínimo de ${fmt(s.minExam)}.`]);
    if (r.status === "secured") alerts.push(["ok", "OK", "Aunque saques un 0 en lo que queda, ya tienes la asignatura aprobada."]);
    if (r.status === "impossible") alerts.push(["bad", "ALERTA", "Ni con un 10 en todo lo pendiente llegarías al aprobado. Consulta la recuperación."]);
    if (r.status === "empty") alerts.push(["info", "INFO", "Crea los RA de la asignatura con su peso, reparte en cada uno los parciales y tareas que lo evalúan y escribe las notas que ya tengas. Si un examen evalúa varios RA, añádelo en cada RA con la nota de esa parte."]);
    panel.querySelector("#alerts").innerHTML = alerts.map(([c, t, m]) => `<div class="alert ${c}"><span class="tag ${c}">[${t}]</span><span>${m}</span></div>`).join("");

    renderSim(s, r);
    renderOverview();
  }

  let simValue = 5;
  function renderSim(s, r) {
    const sim = document.getElementById("sim");
    if (r.raTotal <= 0) { sim.innerHTML = ""; return; }
    if (r.pendW <= 0) {
      sim.innerHTML = `<h3>$ simulador</h3><p class="muted small" style="margin:0">No quedan pruebas pendientes: tu nota final es <b class="${gradeClass(r.final, s.pass)}">${fmt(r.final)}</b>.</p>`;
      return;
    }
    const cells = Array.from({ length: 11 }, (_, v) => {
      const { f, ok } = simulate(s, r, v);
      return `<div class="sim-cell ${ok ? "pass" : "fail"}"><small>saco ${v}</small>${fmt(f, 1)}</div>`;
    }).join("");
    const cur = simulate(s, r, simValue);
    sim.innerHTML = `
      <h3>$ simulador</h3>
      <p class="muted small" style="margin:0">¿Qué nota final tendrías si sacas lo mismo en todo lo pendiente? En verde: aprobada${s.requireAll ? " con todos los RA superados" : ""}.</p>
      <div class="sim-row">
        <input type="range" id="sim-range" min="0" max="10" step="0.25" value="${simValue}" aria-label="Nota simulada">
        <span class="sim-out">saco <span class="info" id="sim-v">${fmt(simValue)}</span> → nota <span id="sim-r" class="${cur.ok ? "ok" : "bad"}">${fmt(cur.f)}</span></span>
      </div>
      <div class="sim-table">${cells}</div>`;
  }

  function renderAll() { renderTabs(); renderPanel(); }

  // ---------- Eventos ----------
  const findRA = (s, el) => {
    const box = el.closest(".ra");
    return box ? s.ras.find((x) => x.id === box.dataset.ra) : null;
  };

  document.addEventListener("click", (e) => {
    const t = e.target;
    const card = t.closest(".s-card, .tab[data-id]");
    if (card) {
      state.active = card.dataset.id; save(); renderAll();
      if (card.classList.contains("s-card")) document.querySelector(".detail").scrollIntoView({ behavior: "smooth", block: "start" });
      return;
    }
    if (t.id === "add-subject") {
      const s = newSubject("Nueva asignatura", state.subjects.length);
      state.subjects.push(s); state.active = s.id; save(); renderAll();
      document.getElementById("subj-name").select();
      return;
    }
    if (t.id === "btn-export") {
      const blob = new Blob([JSON.stringify(state, null, 2)], { type: "application/json" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `notas-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(a.href);
      return;
    }
    const s = activeSubject();
    if (t.id === "add-ra") {
      const n = s.ras.length + 1;
      s.ras.push(newRA(n, 0)); save(); renderPanel();
      const boxes = document.querySelectorAll(".ra");
      boxes[boxes.length - 1].querySelector(".ra-weight").focus();
      return;
    }
    if (t.id === "equal-ra") {
      const n = s.ras.length;
      const base = Math.floor((100 / n) * 100) / 100;
      s.ras.forEach((ra, i) => (ra.weight = i === 0 ? +(100 - base * (n - 1)).toFixed(2) : base));
      save(); renderPanel();
      return;
    }
    if (t.dataset.add) {
      const ra = findRA(s, t);
      if (!ra) return;
      const names = { parcial: "Parcial", tarea: "Tarea", final: "Examen final" };
      const n = ra.items.filter((i) => i.type === t.dataset.add).length + 1;
      ra.items.push(newItem(t.dataset.add === "final" ? names.final : `${names[t.dataset.add]} ${n}`, t.dataset.add, 0));
      save(); renderPanel();
      const rows = document.querySelectorAll(`.ra[data-ra="${ra.id}"] .rows tr`);
      rows[rows.length - 1].querySelector(".in-weight").focus();
      return;
    }
    if (t.classList.contains("del")) {
      const ra = findRA(s, t);
      const id = t.closest("tr").dataset.id;
      ra.items = ra.items.filter((i) => i.id !== id); save(); renderPanel();
      return;
    }
    if (t.classList.contains("del-ra")) {
      const ra = findRA(s, t);
      if (s.ras.length === 1) return alert("Tiene que quedar al menos un RA.");
      if (!confirm(`¿Eliminar ${ra.name} y todas sus notas?`)) return;
      s.ras = s.ras.filter((x) => x.id !== ra.id); save(); renderPanel();
      return;
    }
    if (t.id === "clear-grades") {
      if (!confirm(`¿Borrar todas las notas de "${s.name}"? Los RA y porcentajes se mantienen.`)) return;
      s.ras.forEach((ra) => ra.items.forEach((i) => (i.grade = null))); save(); renderPanel();
      return;
    }
    if (t.id === "del-subject") {
      if (state.subjects.length === 1) return alert("Tiene que quedar al menos una asignatura.");
      if (!confirm(`¿Eliminar "${s.name}" y todas sus notas?`)) return;
      state.subjects = state.subjects.filter((x) => x.id !== s.id);
      state.active = state.subjects[0].id; save(); renderAll();
    }
  });

  document.addEventListener("input", (e) => {
    const t = e.target;
    const s = activeSubject();
    if (t.id === "sim-range") {
      simValue = +t.value;
      const r = compute(s);
      const { f, ok } = simulate(s, r, simValue);
      document.getElementById("sim-v").textContent = fmt(simValue);
      const out = document.getElementById("sim-r");
      out.textContent = fmt(f);
      out.className = ok ? "ok" : "bad";
      return;
    }
    if (t.id === "subj-name") { s.name = t.value || "Asignatura"; save(); renderTabs(); renderOverview(); return; }
    if (t.id === "subj-pass") { s.pass = isNum(t.value) ? clamp(+t.value, 0, 10) : 5; save(); updateComputed(); return; }
    if (t.id === "subj-min") { s.minExam = isNum(t.value) ? clamp(+t.value, 0, 10) : null; save(); updateComputed(); return; }
    if (t.id === "subj-req") { s.requireAll = t.checked; save(); updateComputed(); return; }

    const ra = findRA(s, t);
    if (!ra) return;
    if (t.classList.contains("ra-name")) { ra.name = t.value || "RA"; save(); updateComputed(); return; }
    if (t.classList.contains("ra-desc")) { ra.desc = t.value; save(); return; }
    if (t.classList.contains("ra-weight")) { ra.weight = isNum(t.value) ? Math.max(0, +t.value) : 0; save(); updateComputed(); return; }

    const tr = t.closest(".rows tr");
    if (!tr) return;
    const it = ra.items.find((i) => i.id === tr.dataset.id);
    if (!it) return;
    if (t.classList.contains("in-name")) it.name = t.value;
    if (t.classList.contains("in-type")) it.type = t.value;
    if (t.classList.contains("in-weight")) it.weight = isNum(t.value) ? Math.max(0, +t.value) : 0;
    if (t.classList.contains("in-grade")) it.grade = isNum(t.value) ? +t.value : null;
    save(); updateComputed();
  });

  document.getElementById("file-import").addEventListener("change", async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    try {
      const data = JSON.parse(await file.text());
      if (!data || !Array.isArray(data.subjects) || !data.subjects.length) throw new Error();
      if (!confirm("Esto sustituirá todas tus notas actuales por las del archivo. ¿Continuar?")) return;
      state = sanitize(data); save(); renderAll();
    } catch {
      alert("El archivo no es una copia válida de GradeOS.");
    } finally {
      e.target.value = "";
    }
  });

  renderAll();
})();
