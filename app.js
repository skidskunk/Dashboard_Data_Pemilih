const CONFIG_SHEET_URL = "https://script.google.com/macros/s/AKfycbzlJNtqpEwrELsTLOXqyNLyj9NJ4k_7E7wWfXtqeknYYDb9QF3n1Y7ynBNAjRwZEyiG_w/exec";

const PERIOD_LABELS = {
  dpt_pemilu2024: "DPT Pemilu 2024",
  dpt_pilkada2024: "DPT Pilkada 2024",
  pdpb2025_sem1_2025: "PDPB Semester 1 2025",
  pdpb2025_sem2_2025: "PDPB Semester 2 2025",
  pdpb2025_sem1_2026: "PDPB Semester 1 2026",
  pdpb2025_sem2_2026: "PDPB Semester 2 2026"
};

const KABUPATEN_COORDS = {
  "pasangkayu": [-1.05, 119.35],
  "mamuju": [-2.68, 118.89],
  "mamasa": [-2.95, 119.37],
  "polewali mandar": [-3.43, 119.20],
  "majene": [-3.54, 118.97],
  "mamuju tengah": [-2.20, 119.10]
};

const KABUPATEN_ORDER = [
  "pasangkayu",
  "mamuju",
  "mamasa",
  "polewali mandar",
  "majene",
  "mamuju tengah"
];

const KABUPATEN_COLORS = {
  "pasangkayu": "#2563eb",
  "mamuju": "#059669",
  "mamasa": "#d97706",
  "polewali mandar": "#7c3aed",
  "majene": "#db2777",
  "mamuju tengah": "#0891b2"
};

const state = {
  periods: [],
  rawRows: [],
  aggregated: {}, // { [period]: { byKab: { [kab]: {...} }, prov: {...} } }
  selectedPeriod: "",
  lastUpdated: "",
  sortKey: "kabupaten",
  sortDir: "asc",
  searchQuery: "",
  filterKab: "ALL",
  map: null,
  markerLayer: null,
  markersByKab: {},
  dynamicsChart: null
};

// ==================== HELPERS ====================
function fmtNum(n) {
  return new Intl.NumberFormat("id-ID").format(Math.round(n || 0));
}

function fmtPct(part, total) {
  if (!total) return "0,00%";
  const val = (part / total) * 100;
  return val.toFixed(2).replace(".", ",") + "%";
}

function fmtDiff(diff) {
  if (diff === null || diff === undefined) {
    return { text: "-", cls: "diff-neutral", textCls: "text-neutral" };
  }
  if (diff > 0) {
    return { text: `▲ +${fmtNum(diff)}`, cls: "diff-up", textCls: "text-up" };
  }
  if (diff < 0) {
    return { text: `▼ -${fmtNum(Math.abs(diff))}`, cls: "diff-down", textCls: "text-down" };
  }
  return { text: "0", cls: "diff-neutral", textCls: "text-neutral" };
}

function getPeriodLabel(code) {
  if (!code) return "-";
  return PERIOD_LABELS[code] || code.toUpperCase();
}

function getShortPeriodLabel(code) {
  const full = getPeriodLabel(code);
  return full
    .replace("DPT ", "")
    .replace("PDPB Semester ", "Sem ");
}

function titleCase(str) {
  return String(str || "")
    .toLowerCase()
    .split(" ")
    .map((w) => (w ? w[0].toUpperCase() + w.slice(1) : ""))
    .join(" ");
}

function formatLastUpdated(isoStr) {
  if (!isoStr) return "-";
  const d = new Date(isoStr);
  if (Number.isNaN(d.getTime())) return isoStr;
  return new Intl.DateTimeFormat("id-ID", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit"
  }).format(d);
}

// ==================== DATA FETCHING & PARSING ====================
async function fetchDashboardData() {
  setLoading(true);
  hideErrorBanner();

  let payload = null;
  let usedFallback = false;

  const isUrlConfigured =
    CONFIG_SHEET_URL &&
    CONFIG_SHEET_URL !== "PASTE_URL_WEB_APP_APPS_SCRIPT_DISINI" &&
    CONFIG_SHEET_URL.startsWith("http");

  if (isUrlConfigured) {
    try {
      const res = await fetch(CONFIG_SHEET_URL, { cache: "no-store" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = await res.json();
      if (!json || json.status !== "ok" || !Array.isArray(json.periods) || !Array.isArray(json.data)) {
        throw new Error("Format JSON tidak sesuai kontrak API");
      }
      payload = json;
    } catch (err) {
      console.warn("Gagal memuat dari CONFIG_SHEET_URL:", err);
      usedFallback = true;
    }
  } else {
    usedFallback = true;
  }

  if (usedFallback) {
    showErrorBanner(
      isUrlConfigured
        ? "Gagal memuat data dari Spreadsheet"
        : "Gagal memuat data dari Spreadsheet (CONFIG_SHEET_URL belum diisi)"
    );
    try {
      const fallbackRes = await fetch("data_contoh.json", { cache: "no-store" });
      if (!fallbackRes.ok) throw new Error(`HTTP ${fallbackRes.status}`);
      payload = await fallbackRes.json();
    } catch (fallbackErr) {
      console.error("Gagal memuat data_contoh.json:", fallbackErr);
      setLoading(false);
      return;
    }
  }

  processPayload(payload);
  setLoading(false);
}

function processPayload(payload) {
  state.periods = payload.periods || [];
  state.rawRows = payload.data || [];
  state.lastUpdated = payload.last_updated || "";

  // Aggregate per period & kabupaten
  const agg = {};
  state.periods.forEach((p) => {
    agg[p] = {
      byKab: {},
      prov: { jumlah_kec: 0, jumlah_kel_desa: 0, L: 0, P: 0, total: 0, diff: null }
    };
  });

  state.rawRows.forEach((row) => {
    const period = String(row.keterangan || "").trim();
    if (!agg[period]) return;

    const kab = String(row.kabupaten || "").trim().toLowerCase();
    const jk = String(row.jenis_kelamin || "").trim().toUpperCase();
    const pemilih = Number(row.jumlah_pemilih) || 0;
    const kec = Number(row.jumlah_kec) || 0;
    const kel = Number(row.jumlah_kel_desa ?? row.Jumlah_kel_desa) || 0;

    if (!agg[period].byKab[kab]) {
      agg[period].byKab[kab] = {
        kode_kab: String(row.kode_kab || ""),
        kabupaten: kab,
        jumlah_kec: kec,
        jumlah_kel_desa: kel,
        L: 0,
        P: 0,
        total: 0,
        diff: null
      };
    }

    const entry = agg[period].byKab[kab];
    if (kec > entry.jumlah_kec) entry.jumlah_kec = kec;
    if (kel > entry.jumlah_kel_desa) entry.jumlah_kel_desa = kel;

    if (jk === "L") entry.L += pemilih;
    else if (jk === "P") entry.P += pemilih;
    entry.total = entry.L + entry.P;
  });

  // Compute province totals & diffs vs previous period
  state.periods.forEach((p, idx) => {
    const prevPeriod = idx > 0 ? state.periods[idx - 1] : null;
    const periodObj = agg[p];
    let provKec = 0;
    let provKel = 0;
    let provL = 0;
    let provP = 0;

    Object.keys(periodObj.byKab).forEach((kab) => {
      const kData = periodObj.byKab[kab];
      provKec += kData.jumlah_kec;
      provKel += kData.jumlah_kel_desa;
      provL += kData.L;
      provP += kData.P;

      if (prevPeriod && agg[prevPeriod].byKab[kab]) {
        kData.diff = kData.total - agg[prevPeriod].byKab[kab].total;
      } else {
        kData.diff = null;
      }
    });

    periodObj.prov.jumlah_kec = provKec;
    periodObj.prov.jumlah_kel_desa = provKel;
    periodObj.prov.L = provL;
    periodObj.prov.P = provP;
    periodObj.prov.total = provL + provP;

    if (prevPeriod) {
      periodObj.prov.diff = periodObj.prov.total - agg[prevPeriod].prov.total;
    }
  });

  state.aggregated = agg;

  // Populate dropdown periods & set default to last period
  populatePeriodSelect();
  populateFilterKabSelect();

  document.getElementById("lastUpdatedText").textContent =
    `Terakhir update: ${formatLastUpdated(state.lastUpdated)}`;

  renderAll();
}

function populatePeriodSelect() {
  const select = document.getElementById("periodSelect");
  select.innerHTML = "";

  state.periods.forEach((p) => {
    const opt = document.createElement("option");
    opt.value = p;
    opt.textContent = getPeriodLabel(p);
    select.appendChild(opt);
  });

  if (state.periods.length > 0) {
    if (!state.selectedPeriod || !state.periods.includes(state.selectedPeriod)) {
      state.selectedPeriod = state.periods[state.periods.length - 1];
    }
    select.value = state.selectedPeriod;
  }
}

function populateFilterKabSelect() {
  const select = document.getElementById("tableFilterSelect");
  const current = select.value;
  select.innerHTML = '<option value="ALL">Semua Kabupaten</option>';

  getOrderedKabupatenList().forEach((kab) => {
    const opt = document.createElement("option");
    opt.value = kab;
    opt.textContent = titleCase(kab);
    select.appendChild(opt);
  });

  if (current && Array.from(select.options).some((o) => o.value === current)) {
    select.value = current;
  } else {
    state.filterKab = "ALL";
  }
}

function getOrderedKabupatenList() {
  const periodData = state.aggregated[state.selectedPeriod];
  const keys = periodData ? Object.keys(periodData.byKab) : [];
  const ordered = KABUPATEN_ORDER.filter((k) => keys.includes(k));
  const extra = keys.filter((k) => !KABUPATEN_ORDER.includes(k)).sort();
  return [...ordered, ...extra];
}

// ==================== RENDER ALL ====================
function renderAll() {
  if (!state.selectedPeriod || !state.aggregated[state.selectedPeriod]) return;
  renderMapMarkers();
  renderSideCard();
  renderDynamicsSection();
  renderDetailTable();
}

// ==================== 5B LEFT: LEAFLET MAP ====================
function initMap() {
  if (state.map) return;
  state.map = L.map("map", {
    center: [-2.45, 119.15],
    zoom: 8,
    scrollWheelZoom: true
  });

  L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
    maxZoom: 18
  }).addTo(state.map);

  state.markerLayer = L.layerGroup().addTo(state.map);
}

function renderMapMarkers() {
  initMap();
  state.markerLayer.clearLayers();
  state.markersByKab = {};

  const periodObj = state.aggregated[state.selectedPeriod];
  if (!periodObj) return;

  const kabList = Object.values(periodObj.byKab);
  if (kabList.length === 0) return;

  const totals = kabList.map((k) => k.total);
  const minTotal = Math.min(...totals);
  const maxTotal = Math.max(...totals);

  const bounds = [];

  kabList.forEach((kData) => {
    const coords = KABUPATEN_COORDS[kData.kabupaten];
    if (!coords) return;
    bounds.push(coords);

    // Proportional diameter (24px .. 46px)
    let size = 32;
    if (maxTotal > minTotal) {
      const ratio = (kData.total - minTotal) / (maxTotal - minTotal);
      size = Math.round(24 + ratio * 22);
    }

    const isMaleMajority = kData.L > kData.P;
    const colorClass = isMaleMajority ? "pin-male" : "pin-female";
    const diffInfo = fmtDiff(kData.diff);

    const iconHtml = `
      <div class="pin-container" style="width:${size}px;height:${size}px;">
        <div class="pin-perm-label">
          <span class="pin-kab-name">${titleCase(kData.kabupaten)}</span>
          ${fmtNum(kData.total)} | L: ${fmtNum(kData.L)} | P: ${fmtNum(kData.P)}
        </div>
        <div class="pin-circle ${colorClass}" style="width:${size}px;height:${size}px;"></div>
      </div>
    `;

    const customIcon = L.divIcon({
      className: "custom-pin-wrapper",
      html: iconHtml,
      iconSize: [size, size],
      iconAnchor: [size / 2, size / 2],
      popupAnchor: [0, -size / 2 - 6]
    });

    const popupHtml = `
      <div class="popup-card">
        <div class="popup-title">Kab. ${titleCase(kData.kabupaten)}</div>
        <div class="popup-wilayah">${fmtNum(kData.jumlah_kec)} Kec &bull; ${fmtNum(kData.jumlah_kel_desa)} Kel/Desa</div>
        <table class="popup-table">
          <tr>
            <th>Laki-laki (L)</th>
            <td class="num">${fmtNum(kData.L)} (${fmtPct(kData.L, kData.total)})</td>
          </tr>
          <tr>
            <th>Perempuan (P)</th>
            <td class="num">${fmtNum(kData.P)} (${fmtPct(kData.P, kData.total)})</td>
          </tr>
          <tr>
            <th>Total Pemilih</th>
            <td class="num">${fmtNum(kData.total)}</td>
          </tr>
        </table>
        <div class="popup-diff ${diffInfo.cls}">
          Selisih: ${diffInfo.text}
        </div>
      </div>
    `;

    const marker = L.marker(coords, { icon: customIcon }).bindPopup(popupHtml);
    marker.addTo(state.markerLayer);
    state.markersByKab[kData.kabupaten] = marker;
  });

  if (bounds.length > 0 && !state.mapInitializedBounds) {
    state.map.fitBounds(bounds, { padding: [55, 45] });
    state.mapInitializedBounds = true;
  }
}

// ==================== 5B RIGHT: SIDE SUMMARY CARD ====================
function renderSideCard() {
  const periodObj = state.aggregated[state.selectedPeriod];
  if (!periodObj) return;

  const prov = periodObj.prov;
  document.getElementById("summaryPeriodLabel").textContent =
    `Periode: ${getPeriodLabel(state.selectedPeriod)}`;

  document.getElementById("provTotalNumber").textContent = fmtNum(prov.total);

  const diffEl = document.getElementById("provDiffBadge");
  const diffInfo = fmtDiff(prov.diff);
  diffEl.textContent = prov.diff === null ? "Periode Awal" : `${diffInfo.text} vs periode lalu`;
  diffEl.className = `prov-diff ${diffInfo.cls}`;

  const malePctNum = prov.total ? (prov.L / prov.total) * 100 : 0;
  const femalePctNum = prov.total ? (prov.P / prov.total) * 100 : 0;

  document.getElementById("provMaleVal").textContent = fmtNum(prov.L);
  document.getElementById("provMalePct").textContent = fmtPct(prov.L, prov.total);
  document.getElementById("provMaleBar").style.width = `${malePctNum.toFixed(2)}%`;

  document.getElementById("provFemaleVal").textContent = fmtNum(prov.P);
  document.getElementById("provFemalePct").textContent = fmtPct(prov.P, prov.total);
  document.getElementById("provFemaleBar").style.width = `${femalePctNum.toFixed(2)}%`;

  document.getElementById("provTotalKec").textContent = fmtNum(prov.jumlah_kec);
  document.getElementById("provTotalKel").textContent = fmtNum(prov.jumlah_kel_desa);

  const listEl = document.getElementById("miniKabList");
  listEl.innerHTML = "";

  getOrderedKabupatenList().forEach((kab) => {
    const kData = periodObj.byKab[kab];
    if (!kData) return;

    const li = document.createElement("li");
    li.className = "mini-kab-item";
    li.innerHTML = `
      <div>
        <div class="mini-kab-name">${titleCase(kab)}</div>
        <div class="mini-kab-lp">L: ${fmtNum(kData.L)} &bull; P: ${fmtNum(kData.P)}</div>
      </div>
      <div class="mini-kab-total">${fmtNum(kData.total)}</div>
    `;
    li.addEventListener("click", () => {
      const coords = KABUPATEN_COORDS[kab];
      const marker = state.markersByKab[kab];
      if (coords && state.map) {
        state.map.setView(coords, 10, { animate: true });
        if (marker) {
          setTimeout(() => marker.openPopup(), 250);
        }
      }
    });
    listEl.appendChild(li);
  });
}

// ==================== 5C: GRAFIK DINAMIKA & TABEL DINAMIKA ====================
const dynamicsLabelPlugin = {
  id: "dynamicsLabelPlugin",
  afterDatasetsDraw(chart) {
    const { ctx } = chart;
    const metas = chart.data.datasets
      .map((ds, idx) => ({ ds, idx, meta: chart.getDatasetMeta(idx) }))
      .filter((item) => item.ds.type === "line" && !item.meta.hidden);

    if (metas.length === 0) return;

    // Prefer Provinsi line if visible, otherwise draw labels for visible kabupaten lines
    const provLine = metas.find((m) => m.ds.isProvLine);
    const targetLines = provLine ? [provLine] : metas.slice(0, 2);

    ctx.save();
    ctx.textAlign = "center";

    targetLines.forEach(({ ds, meta }) => {
      const points = meta.data;
      const values = ds.data;

      points.forEach((pt, i) => {
        const val = values[i];
        if (val == null) return;

        // Draw point total above point
        ctx.font = "700 10.5px Inter, sans-serif";
        ctx.fillStyle = "#0f294a";
        ctx.fillText(fmtNum(val), pt.x, pt.y - 10);

        // Draw segment diff label between i-1 and i
        if (i > 0 && values[i - 1] != null) {
          const prevPt = points[i - 1];
          const diff = val - values[i - 1];
          const midX = (prevPt.x + pt.x) / 2;
          const midY = (prevPt.y + pt.y) / 2;

          let label = "0";
          let color = "#64748b";
          if (diff > 0) {
            label = `▲ +${fmtNum(diff)}`;
            color = "#15803d";
          } else if (diff < 0) {
            label = `▼ -${fmtNum(Math.abs(diff))}`;
            color = "#b91c1c";
          }

          ctx.font = "700 10px Inter, sans-serif";
          const textWidth = ctx.measureText(label).width;
          ctx.fillStyle = "rgba(255, 255, 255, 0.88)";
          ctx.fillRect(midX - textWidth / 2 - 4, midY - 17, textWidth + 8, 15);
          ctx.fillStyle = color;
          ctx.fillText(label, midX, midY - 6);
        }
      });
    });

    ctx.restore();
  }
};

function renderDynamicsSection() {
  renderDynamicsSummary();
  renderDynamicsChart();
  renderDynamicsTable();
}

function renderDynamicsSummary() {
  const periods = state.periods;
  if (periods.length < 2) {
    document.getElementById("sumMaxIncrease").textContent = "-";
    document.getElementById("sumMaxDecrease").textContent = "-";
    document.getElementById("sumTotalGrowth").textContent = "-";
    return;
  }

  let maxInc = { val: -Infinity, from: "", to: "" };
  let maxDec = { val: Infinity, from: "", to: "" };

  for (let i = 1; i < periods.length; i++) {
    const prevP = periods[i - 1];
    const currP = periods[i];
    const diff = state.aggregated[currP].prov.total - state.aggregated[prevP].prov.total;

    if (diff > maxInc.val) {
      maxInc = { val: diff, from: prevP, to: currP };
    }
    if (diff < maxDec.val) {
      maxDec = { val: diff, from: prevP, to: currP };
    }
  }

  const maxIncEl = document.getElementById("sumMaxIncrease");
  const maxIncSub = document.getElementById("sumMaxIncreasePeriod");
  if (maxInc.val > 0) {
    maxIncEl.textContent = `▲ +${fmtNum(maxInc.val)}`;
    maxIncEl.className = "dyn-sum-val text-up";
    maxIncSub.textContent = `${getShortPeriodLabel(maxInc.from)} → ${getShortPeriodLabel(maxInc.to)}`;
  } else {
    maxIncEl.textContent = "Tidak ada kenaikan";
    maxIncEl.className = "dyn-sum-val text-neutral";
    maxIncSub.textContent = "-";
  }

  const maxDecEl = document.getElementById("sumMaxDecrease");
  const maxDecSub = document.getElementById("sumMaxDecreasePeriod");
  if (maxDec.val < 0) {
    maxDecEl.textContent = `▼ -${fmtNum(Math.abs(maxDec.val))}`;
    maxDecEl.className = "dyn-sum-val text-down";
    maxDecSub.textContent = `${getShortPeriodLabel(maxDec.from)} → ${getShortPeriodLabel(maxDec.to)}`;
  } else {
    maxDecEl.textContent = "Tidak ada penurunan";
    maxDecEl.className = "dyn-sum-val text-neutral";
    maxDecSub.textContent = `Kenaikan terkecil: +${fmtNum(maxDec.val)} (${getShortPeriodLabel(maxDec.from)} → ${getShortPeriodLabel(maxDec.to)})`;
  }

  const firstP = periods[0];
  const lastP = periods[periods.length - 1];
  const totalGrowth = state.aggregated[lastP].prov.total - state.aggregated[firstP].prov.total;
  const totalGrowthEl = document.getElementById("sumTotalGrowth");
  const growthInfo = fmtDiff(totalGrowth);
  totalGrowthEl.textContent = growthInfo.text;
  totalGrowthEl.className = `dyn-sum-val ${growthInfo.textCls}`;
  document.getElementById("sumTotalGrowthPeriod").textContent =
    `${getShortPeriodLabel(firstP)} → ${getShortPeriodLabel(lastP)}`;
}

function renderDynamicsChart() {
  const ctx = document.getElementById("dynamicsChart").getContext("2d");
  const labels = state.periods.map((p) => getShortPeriodLabel(p));
  const provSeries = state.periods.map((p) => state.aggregated[p].prov.total);

  const datasets = [
    {
      label: "Provinsi Sulbar (Batang)",
      type: "bar",
      data: provSeries,
      backgroundColor: "rgba(15, 41, 74, 0.14)",
      borderColor: "rgba(15, 41, 74, 0.35)",
      borderWidth: 1,
      borderRadius: 6,
      order: 3
    },
    {
      label: "Provinsi Sulbar (Garis)",
      type: "line",
      isProvLine: true,
      data: provSeries,
      borderColor: "#b91c1c",
      backgroundColor: "#b91c1c",
      borderWidth: 3,
      pointRadius: 5,
      pointHoverRadius: 7,
      tension: 0.2,
      order: 1
    }
  ];

  getOrderedKabupatenList().forEach((kab) => {
    const color = KABUPATEN_COLORS[kab] || "#475569";
    datasets.push({
      label: titleCase(kab),
      type: "line",
      data: state.periods.map((p) => state.aggregated[p].byKab[kab]?.total ?? null),
      borderColor: color,
      backgroundColor: color,
      borderWidth: 2,
      pointRadius: 3.5,
      pointHoverRadius: 6,
      tension: 0.2,
      order: 2
    });
  });

  if (state.dynamicsChart) {
    state.dynamicsChart.destroy();
  }

  state.dynamicsChart = new Chart(ctx, {
    data: { labels, datasets },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      layout: {
        padding: { top: 28, right: 20, left: 8, bottom: 4 }
      },
      interaction: {
        mode: "index",
        intersect: false
      },
      plugins: {
        legend: {
          position: "bottom",
          labels: {
            usePointStyle: true,
            padding: 14,
            font: { family: "Inter", size: 11.5, weight: "600" }
          }
        },
        tooltip: {
          callbacks: {
            label(context) {
              return `${context.dataset.label}: ${fmtNum(context.parsed.y)}`;
            }
          }
        }
      },
      scales: {
        y: {
          beginAtZero: false,
          ticks: {
            callback: (val) => fmtNum(val),
            font: { family: "Inter", size: 11 }
          },
          grid: { color: "#e2e8f0" }
        },
        x: {
          ticks: {
            font: { family: "Inter", size: 11, weight: "600" }
          },
          grid: { display: false }
        }
      }
    },
    plugins: [dynamicsLabelPlugin]
  });
}

function renderDynamicsTable() {
  const thead = document.getElementById("dynamicsTableHead");
  const tbody = document.getElementById("dynamicsTableBody");
  const periods = state.periods;

  // Build Header: Kabupaten | [Periods] | [Diffs]
  let headHtml = "<tr><th>Kabupaten</th>";
  periods.forEach((p) => {
    headHtml += `<th class="num">${getShortPeriodLabel(p)}</th>`;
  });
  for (let i = 1; i < periods.length; i++) {
    headHtml += `<th class="num">Δ ${getShortPeriodLabel(periods[i - 1])} → ${getShortPeriodLabel(periods[i])}</th>`;
  }
  headHtml += "</tr>";
  thead.innerHTML = headHtml;

  // Build Rows
  let bodyHtml = "";
  getOrderedKabupatenList().forEach((kab) => {
    bodyHtml += `<tr><td class="kab-cell">${titleCase(kab)}</td>`;
    periods.forEach((p) => {
      const val = state.aggregated[p].byKab[kab]?.total ?? 0;
      bodyHtml += `<td class="num">${fmtNum(val)}</td>`;
    });
    for (let i = 1; i < periods.length; i++) {
      const prev = state.aggregated[periods[i - 1]].byKab[kab]?.total ?? 0;
      const curr = state.aggregated[periods[i]].byKab[kab]?.total ?? 0;
      const diffInfo = fmtDiff(curr - prev);
      bodyHtml += `<td class="num ${diffInfo.textCls}">${diffInfo.text}</td>`;
    }
    bodyHtml += "</tr>";
  });

  // Provinsi Row
  bodyHtml += `<tr class="prov-row"><td>PROVINSI SULAWESI BARAT</td>`;
  periods.forEach((p) => {
    bodyHtml += `<td class="num">${fmtNum(state.aggregated[p].prov.total)}</td>`;
  });
  for (let i = 1; i < periods.length; i++) {
    const prev = state.aggregated[periods[i - 1]].prov.total;
    const curr = state.aggregated[periods[i]].prov.total;
    const diffInfo = fmtDiff(curr - prev);
    bodyHtml += `<td class="num ${diffInfo.textCls}">${diffInfo.text}</td>`;
  }
  bodyHtml += "</tr>";

  tbody.innerHTML = bodyHtml;
}

// ==================== 5D: TABEL DETAIL PERIODE TERPILIH ====================
function renderDetailTable() {
  const periodObj = state.aggregated[state.selectedPeriod];
  if (!periodObj) return;

  document.getElementById("detailPeriodLabel").textContent =
    `Periode: ${getPeriodLabel(state.selectedPeriod)}`;

  let rows = Object.values(periodObj.byKab);

  if (state.filterKab && state.filterKab !== "ALL") {
    rows = rows.filter((r) => r.kabupaten === state.filterKab);
  }
  if (state.searchQuery.trim() !== "") {
    const q = state.searchQuery.trim().toLowerCase();
    rows = rows.filter((r) => r.kabupaten.includes(q));
  }

  // Sort
  rows.sort((a, b) => {
    const key = state.sortKey;
    const dir = state.sortDir === "asc" ? 1 : -1;
    if (key === "kabupaten") {
      return a.kabupaten.localeCompare(b.kabupaten) * dir;
    }
    const valA = a[key] ?? -Infinity;
    const valB = b[key] ?? -Infinity;
    return (valA - valB) * dir;
  });

  // Update sort indicators
  document.querySelectorAll("#detailTable th.sortable").forEach((th) => {
    const ind = th.querySelector(".sort-ind");
    if (th.dataset.sort === state.sortKey) {
      ind.textContent = state.sortDir === "asc" ? "▲" : "▼";
    } else {
      ind.textContent = "";
    }
  });

  const tbody = document.getElementById("detailTableBody");
  if (rows.length === 0) {
    tbody.innerHTML = `<tr><td colspan="7" style="text-align:center;color:#64748b;padding:18px;">Data kabupaten tidak ditemukan.</td></tr>`;
  } else {
    tbody.innerHTML = rows
      .map((r) => {
        const diffInfo = fmtDiff(r.diff);
        return `
          <tr>
            <td class="kab-cell">${titleCase(r.kabupaten)}</td>
            <td class="num">${fmtNum(r.jumlah_kec)}</td>
            <td class="num">${fmtNum(r.jumlah_kel_desa)}</td>
            <td class="num">${fmtNum(r.L)}</td>
            <td class="num">${fmtNum(r.P)}</td>
            <td class="num"><strong>${fmtNum(r.total)}</strong></td>
            <td class="num ${diffInfo.textCls}">${diffInfo.text}</td>
          </tr>
        `;
      })
      .join("");
  }

  // Footer Total Provinsi
  const prov = periodObj.prov;
  const provDiff = fmtDiff(prov.diff);
  document.getElementById("detailTableFoot").innerHTML = `
    <tr>
      <td>TOTAL PROVINSI SULAWESI BARAT</td>
      <td class="num">${fmtNum(prov.jumlah_kec)}</td>
      <td class="num">${fmtNum(prov.jumlah_kel_desa)}</td>
      <td class="num">${fmtNum(prov.L)}</td>
      <td class="num">${fmtNum(prov.P)}</td>
      <td class="num">${fmtNum(prov.total)}</td>
      <td class="num ${provDiff.textCls}">${provDiff.text}</td>
    </tr>
  `;
}

// ==================== UI STATES & EVENTS ====================
function setLoading(isLoading) {
  const overlay = document.getElementById("loadingOverlay");
  const refreshBtn = document.getElementById("refreshBtn");
  if (isLoading) {
    overlay.classList.remove("hidden");
    refreshBtn.classList.add("spinning");
  } else {
    overlay.classList.add("hidden");
    refreshBtn.classList.remove("spinning");
  }
}

function showErrorBanner(title) {
  const banner = document.getElementById("errorBanner");
  document.getElementById("errorBannerTitle").textContent = title;
  banner.classList.remove("hidden");
}

function hideErrorBanner() {
  document.getElementById("errorBanner").classList.add("hidden");
}

document.addEventListener("DOMContentLoaded", () => {
  document.getElementById("periodSelect").addEventListener("change", (e) => {
    state.selectedPeriod = e.target.value;
    renderMapMarkers();
    renderSideCard();
    renderDetailTable();
  });

  document.getElementById("refreshBtn").addEventListener("click", () => {
    fetchDashboardData();
  });

  document.getElementById("retryBtn").addEventListener("click", () => {
    fetchDashboardData();
  });

  document.getElementById("tableSearchInput").addEventListener("input", (e) => {
    state.searchQuery = e.target.value;
    renderDetailTable();
  });

  document.getElementById("tableFilterSelect").addEventListener("change", (e) => {
    state.filterKab = e.target.value;
    renderDetailTable();
  });

  document.querySelectorAll("#detailTable th.sortable").forEach((th) => {
    th.addEventListener("click", () => {
      const key = th.dataset.sort;
      if (state.sortKey === key) {
        state.sortDir = state.sortDir === "asc" ? "desc" : "asc";
      } else {
        state.sortKey = key;
        state.sortDir = key === "kabupaten" ? "asc" : "desc";
      }
      renderDetailTable();
    });
  });

  fetchDashboardData();
});
