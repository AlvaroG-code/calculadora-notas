/* GradeOS — calculadora de notas con persistencia en localStorage */
(() => {
  "use strict";

  const STORAGE_KEY = "gradeos.v1";
  const ACCENTS = ["#22d3ee", "#a78bfa", "#4ade80", "#f472b6", "#fbbf24", "#60a5fa", "#fb923c", "#2dd4bf"];
  const DEFAULT_SUBJECTS = [
    "Redes",
    "Implantación de Sistemas",
    "Bases de Datos",
    "Lenguaje de Marcas",
    "Fundamentos de Hardware",
  ];

  const uid = () => Math.random().toString(36).slice(2, 10);

  const defaultItems = () => [
    { id: uid(), name: "Parcial 1", type: "parcial", weight: 20, grade: null },
    { id: uid(), name: "Parcial 2", type: "parcial", weight: 20, grade: null },
    { id: uid(), name: "Tareas y prácticas", type: "tarea", weight: 20, grade: null },
    { id: uid(), name: "Examen final", type: "final", weight: 40, grade: null },
  ];

  const newSubject = (name, i) => ({
    id: uid(),
    name,
    accent: ACCENTS[i % ACCENTS.length],
    pass: 5,
    minExam: null,
    items: defaultItems(),
  });

  // ---------- Estado ----------
  let state = load();

  function load() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const data = JSON.parse(raw);
        if (data && Array.isArray(data.subjects) && data.subjects.length) return sanitize(data);
      }
    } catch (e) { /* almacenamiento no disponible o corrupto */ }
    const subjects = DEFAULT_SUBJECTS.map(newSubject);
    return { subjects, active: subjects[0].id };
  }

  function sanitize(data) {
    const subjects = data.subjects.map((s, i) => ({
      id: String(s.id || uid()),
      name: String(s.name || "Asignatura"),
      accent: s.accent || ACCENTS[i % ACCENTS.length],
      pass: isNum(s.pass) ? +s.pass : 5,
      minExam: isNum(s.minExam) ? +s.minExam : null,
      items: (Array.isArray(s.items) ? s.items : []).map((it) => ({
        id: String(it.id || uid()),
        name: String(it.name || ""),
        type: ["parcial", "tarea", "final"].includes(it.type) ? it.type : "tarea",
        weight: isNum(it.weight) ? +it.weight : 0,
        grade: isNum(it.grade) ? +it.grade : null,
      })),
    }));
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

  // ---------- Cálculo ----------
  function compute(sub) {
    const items = sub.items.filter((it) => it.weight > 0);
    const rawTotal = items.reduce((a, it) => a + it.weight, 0);
    const r = {
      rawTotal, acc: 0, doneW: 0, pendW: 0, current: null, final: null, projected: null,
      needed: null, neededFinal: null, finalAssumption: null, minFails: [], status: "empty", pending: 0, done: 0,
    };
    if (rawTotal <= 0) return r;

    for (const it of items) {
      const w = it.weight / rawTotal; // peso normalizado (0..1)
      if (it.grade !== null) { r.acc += clamp(it.grade, 0, 10) * w; r.doneW += w; r.done++; }
      else { r.pendW += w; r.pending++; }
    }
    if (r.doneW > 0) r.current = r.acc / r.doneW;
    if (r.pending === 0) r.final = r.acc;
    r.projected = r.pending === 0 ? r.acc : r.current !== null ? r.acc + r.current * r.pendW : null;
    if (r.pendW > 0) r.needed = (sub.pass - r.acc) / r.pendW;

    // Nota necesaria en el examen final
    const finals = items.filter((it) => it.type === "final" && it.grade === null);
    if (finals.length) {
      const finalW = finals.reduce((a, it) => a + it.weight / rawTotal, 0);
      const otherPendW = r.pendW - finalW;
      let assumed = 0;
      if (otherPendW > 1e-9) {
        assumed = r.current !== null ? r.current : sub.pass;
        r.finalAssumption = assumed;
      }
      r.neededFinal = (sub.pass - r.acc - assumed * otherPendW) / finalW;
      if (sub.minExam !== null) r.neededFinal = Math.max(r.neededFinal, sub.minExam);
    }

    // Nota mínima en exámenes
    if (sub.minExam !== null) {
      r.minFails = items.filter((it) => it.type !== "tarea" && it.grade !== null && it.grade < sub.minExam);
    }

    if (r.done === 0) r.status = "empty";
    else if (r.pending === 0) r.status = r.final >= sub.pass && !r.minFails.length ? "pass" : "fail";
    else if (r.minFails.length) r.status = "fail";
    else if (r.acc >= sub.pass) r.status = "secured";
    else if (r.needed > 10) r.status = "impossible";
    else if (r.needed > 7) r.status = "risk";
    else r.status = "ontrack";
    return r;
  }

  const STATUS = {
    empty: ["sin notas", "info"],
    pass: ["aprobada", "ok"],
    fail: ["suspensa", "bad"],
    secured: ["aprobado asegurado", "ok"],
    impossible: ["no alcanzable", "bad"],
    risk: ["en riesgo", "warn"],
    ontrack: ["en curso", "ok"],
  };
  const gradeClass = (n, pass) => (n === null ? "muted" : n >= pass ? "ok" : n >= pass - 1 ? "warn" : "bad");

  // ---------- Render: dashboard ----------
  function renderOverview() {
    const results = state.subjects.map((s) => ({ s, r: compute(s) }));
    const withData = results.filter(({ r }) => r.projected !== null);
    const avg = withData.length ? withData.reduce((a, { r }) => a + r.projected, 0) / withData.length : null;
    const passing = results.filter(({ r }) => ["pass", "secured", "ontrack"].includes(r.status)).length;
    const risk = results.filter(({ r }) => ["risk", "impossible", "fail"].includes(r.status)).length;
    const evalPct = results.length ? results.reduce((a, { r }) => a + r.doneW, 0) / results.length : 0;

    document.getElementById("global-stats").innerHTML = `
      <div class="stat"><div class="stat-label">media prevista</div>
        <div class="stat-value ${gradeClass(avg, 5)}">${fmt(avg)}</div>
        <div class="stat-hint">${withData.length}/${results.length} asignaturas con notas</div></div>
      <div class="stat"><div class="stat-label">en buen camino</div>
        <div class="stat-value ok">${passing}<span class="muted" style="font-size:16px">/${results.length}</span></div>
        <div class="stat-hint">aprobadas o en curso</div></div>
      <div class="stat"><div class="stat-label">en riesgo</div>
        <div class="stat-value ${risk ? "bad" : "muted"}">${risk}</div>
        <div class="stat-hint">necesitan más de un 7 o suspensas</div></div>
      <div class="stat"><div class="stat-label">curso evaluado</div>
        <div class="stat-value info">${fmt(evalPct * 100, 0)}%</div>
        <div class="bar"><span style="width:${evalPct * 100}%"></span></div></div>`;

    document.getElementById("subject-cards").innerHTML = results.map(({ s, r }) => {
      const [label, cls] = STATUS[r.status];
      const shown = r.final ?? r.current;
      return `
        <button class="s-card ${s.id === state.active ? "active" : ""}" data-id="${s.id}" style="--accent:${s.accent}">
          <div class="s-card-top"><span class="s-card-name">${esc(s.name)}</span><span class="badge ${cls}">${label}</span></div>
          <div class="s-card-grade ${gradeClass(shown, s.pass)}">${fmt(shown)}</div>
          <div class="s-card-meta">${r.pending ? `necesitas ${r.needed > 10 ? ">10" : fmt(Math.max(0, r.needed ?? 0))} en lo pendiente` : r.done ? "nota final" : "añade tus notas"}</div>
          <div class="bar"><span style="width:${r.doneW * 100}%"></span></div>
        </button>`;
    }).join("");
  }

  // ---------- Render: pestañas y panel ----------
  function renderTabs() {
    const tabs = document.getElementById("tabs");
    tabs.innerHTML = state.subjects.map((s) =>
      `<button class="tab ${s.id === state.active ? "active" : ""}" role="tab" aria-selected="${s.id === state.active}" data-id="${s.id}" style="--accent:${s.accent}">${esc(s.name)}</button>`
    ).join("") + `<button class="tab add" id="add-subject">+ asignatura</button>`;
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
        </div>
      </div>

      <div class="table-wrap">
        <table>
          <thead><tr><th>Prueba</th><th>Tipo</th><th>Peso</th><th>Nota (0–10)</th><th>Aporta</th><th></th></tr></thead>
          <tbody id="rows"></tbody>
          <tfoot><tr><td colspan="2">TOTAL</td><td id="total-w">—</td><td id="total-g">—</td><td id="total-c">—</td><td></td></tr></tfoot>
        </table>
      </div>

      <div class="row-actions">
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <button class="btn primary" data-add="parcial">+ parcial</button>
          <button class="btn primary" data-add="tarea">+ tarea</button>
          <button class="btn primary" data-add="final">+ examen final</button>
        </div>
        <button class="btn ghost" id="clear-grades">limpiar notas</button>
      </div>

      <h2 style="margin-bottom:12px"><span class="hash">#</span> resultado</h2>
      <div class="results" id="results"></div>
      <div class="alerts" id="alerts"></div>

      <div class="sim" id="sim"></div>

      <div class="panel-foot"><button class="btn danger" id="del-subject">eliminar asignatura</button></div>`;

    const tbody = panel.querySelector("#rows");
    const tpl = document.getElementById("tpl-row");
    for (const it of s.items) {
      const tr = tpl.content.firstElementChild.cloneNode(true);
      tr.dataset.id = it.id;
      tr.querySelector(".in-name").value = it.name;
      tr.querySelector(".in-type").value = it.type;
      tr.querySelector(".in-weight").value = it.weight;
      tr.querySelector(".in-grade").value = it.grade ?? "";
      tbody.appendChild(tr);
    }
    updateComputed();
  }

  function updateComputed() {
    const s = activeSubject();
    const r = compute(s);
    const panel = document.getElementById("panel");

    // Aportación por fila
    for (const tr of panel.querySelectorAll("#rows tr")) {
      const it = s.items.find((x) => x.id === tr.dataset.id);
      const c = tr.querySelector(".contrib");
      c.textContent = it && it.grade !== null && r.rawTotal > 0 ? `+${fmt((clamp(it.grade, 0, 10) * it.weight) / r.rawTotal)}` : "—";
      const g = tr.querySelector(".in-grade");
      g.classList.toggle("invalid", it.grade !== null && (it.grade < 0 || it.grade > 10));
    }
    const tw = panel.querySelector("#total-w");
    tw.innerHTML = `<span class="${Math.abs(r.rawTotal - 100) < 0.01 ? "ok" : "warn"}">${fmt(r.rawTotal, 1)}%</span>`;
    panel.querySelector("#total-g").innerHTML = `<span class="${gradeClass(r.current, s.pass)}">${fmt(r.current)}</span>`;
    panel.querySelector("#total-c").textContent = fmt(r.acc);

    // Tarjetas de resultado
    const neededTxt = r.needed === null ? "—" : r.needed <= 0 ? "0" : r.needed > 10 ? ">10" : fmt(r.needed);
    const neededFinalTxt = r.neededFinal === null ? "—" : r.neededFinal <= 0 ? "0" : r.neededFinal > 10 ? ">10" : fmt(r.neededFinal);
    const [label, cls] = STATUS[r.status];
    panel.querySelector("#results").innerHTML = `
      <div class="result"><div class="stat-label">media actual</div>
        <div class="stat-value ${gradeClass(r.current, s.pass)}">${fmt(r.current)}</div>
        <div class="stat-hint">sobre lo evaluado (${fmt(r.doneW * 100, 0)}%)</div></div>
      <div class="result"><div class="stat-label">puntos acumulados</div>
        <div class="stat-value info">${fmt(r.acc)}<span class="muted" style="font-size:15px"> / 10</span></div>
        <div class="bar"><span style="width:${r.acc * 10}%"></span></div></div>
      <div class="result"><div class="stat-label">${r.pending ? "nota prevista" : "nota final"}</div>
        <div class="stat-value ${gradeClass(r.projected, s.pass)}">${fmt(r.projected)}</div>
        <div class="stat-hint"><span class="badge ${cls}">${label}</span></div></div>
      <div class="result highlight"><div class="stat-label">necesitas en el final</div>
        <div class="stat-value ${r.neededFinal === null ? "muted" : r.neededFinal > 10 ? "bad" : r.neededFinal > 7 ? "warn" : "ok"}">${neededFinalTxt}</div>
        <div class="stat-hint">${r.neededFinal === null ? "no hay examen final pendiente" : "para llegar a un " + fmt(s.pass)}</div></div>
      <div class="result"><div class="stat-label">media en lo pendiente</div>
        <div class="stat-value ${r.needed === null ? "muted" : r.needed > 10 ? "bad" : r.needed > 7 ? "warn" : "ok"}">${neededTxt}</div>
        <div class="stat-hint">${r.pending ? `en ${r.pending} prueba${r.pending > 1 ? "s" : ""} (${fmt(r.pendW * 100, 0)}%)` : "no queda nada pendiente"}</div></div>`;

    // Avisos
    const alerts = [];
    if (r.rawTotal > 0 && Math.abs(r.rawTotal - 100) >= 0.01)
      alerts.push(["warn", "PESOS", `Los porcentajes suman ${fmt(r.rawTotal, 1)}% en vez de 100%. Se reparten proporcionalmente para calcular.`]);
    if (r.finalAssumption !== null)
      alerts.push(["info", "SUPUESTO", `Para calcular el final se asume que en el resto de pruebas pendientes sacas ${fmt(r.finalAssumption)} (${r.current !== null ? "tu media actual" : "la nota de aprobado"}).`]);
    if (s.minExam !== null && r.neededFinal !== null)
      alerts.push(["info", "MÍNIMO", `Esta asignatura exige al menos un ${fmt(s.minExam)} en cada examen para hacer media.`]);
    for (const it of r.minFails)
      alerts.push(["bad", "NO COMPENSA", `"${esc(it.name || "Examen")}" tiene un ${fmt(it.grade)}, por debajo del mínimo de ${fmt(s.minExam)}.`]);
    if (r.status === "secured") alerts.push(["ok", "OK", "Aunque saques un 0 en lo que queda, ya tienes la asignatura aprobada."]);
    if (r.status === "impossible") alerts.push(["bad", "ALERTA", "Ni con un 10 en todo lo pendiente llegarías al aprobado. Consulta la recuperación."]);
    if (r.status === "empty") alerts.push(["info", "INFO", "Introduce los porcentajes de cada prueba y las notas que ya tengas. Deja en blanco las que faltan."]);
    panel.querySelector("#alerts").innerHTML = alerts.map(([c, t, m]) => `<div class="alert ${c}"><span class="tag ${c}">[${t}]</span><span>${m}</span></div>`).join("");

    renderSim(s, r);
    renderOverview();
  }

  let simValue = 5;
  function renderSim(s, r) {
    const sim = document.getElementById("sim");
    if (!r.pending || r.rawTotal <= 0) {
      sim.innerHTML = `<h3>$ simulador</h3><p class="muted small" style="margin:0">No quedan pruebas pendientes: tu nota final es <b class="${gradeClass(r.final, s.pass)}">${fmt(r.final)}</b>.</p>`;
      return;
    }
    const result = (v) => r.acc + v * r.pendW;
    const cells = Array.from({ length: 11 }, (_, v) => {
      const f = result(v);
      const ok = f >= s.pass && !r.minFails.length && (s.minExam === null || v >= s.minExam);
      return `<div class="sim-cell ${ok ? "pass" : "fail"}"><small>saco ${v}</small>${fmt(f, 1)}</div>`;
    }).join("");
    sim.innerHTML = `
      <h3>$ simulador</h3>
      <p class="muted small" style="margin:0">¿Qué nota final tendrías si sacas lo mismo en todo lo pendiente?</p>
      <div class="sim-row">
        <input type="range" id="sim-range" min="0" max="10" step="0.25" value="${simValue}" aria-label="Nota simulada">
        <span class="sim-out">saco <span class="info" id="sim-v">${fmt(simValue)}</span> → nota <span id="sim-r" class="${gradeClass(result(simValue), s.pass)}">${fmt(result(simValue))}</span></span>
      </div>
      <div class="sim-table">${cells}</div>`;
  }

  function renderAll() {
    renderTabs();
    renderPanel();
  }

  // ---------- Eventos ----------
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
    const s = activeSubject();
    if (t.dataset.add) {
      const names = { parcial: "Parcial", tarea: "Tarea", final: "Examen final" };
      const n = s.items.filter((i) => i.type === t.dataset.add).length + 1;
      s.items.push({ id: uid(), name: t.dataset.add === "final" ? names.final : `${names[t.dataset.add]} ${n}`, type: t.dataset.add, weight: 0, grade: null });
      save(); renderPanel();
      const rows = document.querySelectorAll("#rows tr");
      rows[rows.length - 1].querySelector(".in-weight").focus();
      return;
    }
    if (t.classList.contains("del")) {
      const id = t.closest("tr").dataset.id;
      s.items = s.items.filter((i) => i.id !== id); save(); renderPanel();
      return;
    }
    if (t.id === "clear-grades") {
      if (!confirm(`¿Borrar todas las notas de "${s.name}"? Los porcentajes se mantienen.`)) return;
      s.items.forEach((i) => (i.grade = null)); save(); renderPanel();
      return;
    }
    if (t.id === "del-subject") {
      if (state.subjects.length === 1) return alert("Tiene que quedar al menos una asignatura.");
      if (!confirm(`¿Eliminar "${s.name}" y todas sus notas?`)) return;
      state.subjects = state.subjects.filter((x) => x.id !== s.id);
      state.active = state.subjects[0].id; save(); renderAll();
      return;
    }
    if (t.id === "btn-export") {
      const blob = new Blob([JSON.stringify(state, null, 2)], { type: "application/json" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `notas-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(a.href);
    }
  });

  document.addEventListener("input", (e) => {
    const t = e.target;
    const s = activeSubject();
    if (t.id === "sim-range") {
      simValue = +t.value;
      const r = compute(s);
      const f = r.acc + simValue * r.pendW;
      document.getElementById("sim-v").textContent = fmt(simValue);
      const out = document.getElementById("sim-r");
      out.textContent = fmt(f);
      out.className = gradeClass(f, s.pass);
      return;
    }
    if (t.id === "subj-name") {
      s.name = t.value || "Asignatura"; save(); renderTabs(); renderOverview(); return;
    }
    if (t.id === "subj-pass") { s.pass = isNum(t.value) ? clamp(+t.value, 0, 10) : 5; save(); updateComputed(); return; }
    if (t.id === "subj-min") { s.minExam = isNum(t.value) ? clamp(+t.value, 0, 10) : null; save(); updateComputed(); return; }

    const tr = t.closest("#rows tr");
    if (!tr) return;
    const it = s.items.find((i) => i.id === tr.dataset.id);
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
