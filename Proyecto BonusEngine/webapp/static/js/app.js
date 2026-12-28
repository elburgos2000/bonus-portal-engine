// BonusEngine Client Engine with Duplicate Detection and Agent Management

let currentCampaign = null;
let currentAgents = [];
let calculatedAgents = [];
let originalModel = null;
let globalDuplicates = { total_duplicates: 0, duplicates_by_bms: {}, duplicates_by_citrix: {}, duplicate_list: [] };

const formatCOP = (num) => {
  if (num === null || num === undefined || isNaN(num)) return "$ 0";
  return "$ " + Math.round(num).toLocaleString("es-CO");
};

const formatPct = (num) => {
  if (num === null || num === undefined || isNaN(num)) return "0%";
  return (num * 100).toFixed(1) + "%";
};

// Initialize App
document.addEventListener("DOMContentLoaded", async () => {
  await refreshDuplicatesData();
  await loadCampaignsList();
  
  // Event listeners
  document.getElementById("campaign-select").addEventListener("change", (e) => {
    loadCampaign(e.target.value);
  });
  
  document.getElementById("search-input").addEventListener("input", filterAndRenderTable);
  document.getElementById("supervisor-filter").addEventListener("change", filterAndRenderTable);
  document.getElementById("status-filter").addEventListener("change", filterAndRenderTable);
  
  document.getElementById("btn-save").addEventListener("click", saveCurrentModel);
  document.getElementById("btn-reset").addEventListener("click", resetCurrentModel);
  document.getElementById("btn-export").addEventListener("click", exportToExcel);
  document.getElementById("btn-recalc").addEventListener("click", () => {
    recalculateAll();
    showToast("Métricas recalculadas en vivo.");
  });
  
  document.getElementById("btn-add-agent").addEventListener("click", openAddAgentModal);
  document.getElementById("btn-show-duplicates").addEventListener("click", openDuplicatesModal);
});

async function refreshDuplicatesData() {
  try {
    const res = await fetch("/api/duplicates");
    globalDuplicates = await res.json();
    
    const btnDup = document.getElementById("btn-show-duplicates");
    const badge = document.getElementById("dup-count-badge");
    
    if (globalDuplicates.total_duplicates > 0) {
      btnDup.style.display = "inline-flex";
      badge.textContent = globalDuplicates.total_duplicates;
    } else {
      btnDup.style.display = "none";
    }
  } catch (err) {
    console.error("Error checking duplicates:", err);
  }
}

async function loadCampaignsList() {
  try {
    const res = await fetch("/api/campaigns");
    const campaigns = await res.json();
    const select = document.getElementById("campaign-select");
    select.innerHTML = "";
    
    campaigns.forEach(c => {
      const opt = document.createElement("option");
      opt.value = c.id;
      opt.textContent = `${c.title} (${c.total_agents} agentes)`;
      select.appendChild(opt);
    });
    
    if (campaigns.length > 0) {
      loadCampaign(campaigns[0].id);
    }
  } catch (err) {
    console.error("Error loading campaigns:", err);
    showToast("Error al conectar con la API de campañas", "error");
  }
}

async function loadCampaign(campaignId) {
  try {
    await refreshDuplicatesData();
    const res = await fetch(`/api/campaign/${campaignId}`);
    currentCampaign = await res.json();
    originalModel = JSON.parse(JSON.stringify(currentCampaign));
    currentAgents = currentCampaign.agentes || [];
    
    const modBadge = document.getElementById("badge-modified");
    if (currentCampaign.is_customized) {
      modBadge.style.display = "inline-block";
    } else {
      modBadge.style.display = "none";
    }
    
    renderModelBlocks();
    populateSupervisorFilter();
    recalculateAll();
  } catch (err) {
    console.error("Error loading campaign details:", err);
    showToast("Error al cargar detalles de la campaña", "error");
  }
}

function renderModelBlocks() {
  if (!currentCampaign) return;
  
  const meta = currentCampaign.metadata || {};
  const gw = currentCampaign.gateway || {};
  const umbrales = currentCampaign.umbrales || {};
  const escalones = umbrales.escalones || [];
  const mods = currentCampaign.modificadores || [];
  const pagos = currentCampaign.pagos_unitarios || [];
  
  document.getElementById("meta-cliente").textContent = meta.cliente || "Kestrel Telecom";
  document.getElementById("meta-lob").textContent = meta.lob || "MASS_NLM";
  document.getElementById("meta-sublob").textContent = meta.sublob || currentCampaign.id;
  document.getElementById("meta-periodo").textContent = meta.periodo || "Octubre 2026";
  document.getElementById("meta-antiguedad").textContent = meta.antiguedad || "Todas";
  
  const bonoInput = document.getElementById("input-bono-base");
  bonoInput.value = meta.bono_base || 263400;
  bonoInput.oninput = (e) => {
    currentCampaign.metadata.bono_base = parseFloat(e.target.value) || 0;
    recalculateAll();
  };
  
  document.getElementById("gw-kpi").value = gw.kpi || "Llamadas Contestadas_VDF";
  document.getElementById("gw-operador").value = gw.operador || "<=";
  const gwMetaInput = document.getElementById("gw-meta");
  gwMetaInput.value = gw.meta || 280;
  gwMetaInput.oninput = (e) => {
    currentCampaign.gateway.meta = parseFloat(e.target.value) || 0;
    recalculateAll();
  };
  
  document.getElementById("umbral-kpi-name").textContent = umbrales.kpi || "FCR7D_VDF";
  const tiersContainer = document.getElementById("tiers-container");
  tiersContainer.innerHTML = "";
  
  escalones.forEach((esc, idx) => {
    const tierDiv = document.createElement("div");
    tierDiv.className = "tier-item";
    tierDiv.innerHTML = `
      <div class="tier-title">${esc.nombre || `Umbral ${idx+1}`} (${(esc.impacto * 100).toFixed(0)}% Bono Base)</div>
      <div class="row-inputs">
        <div>
          <label style="font-size:0.7rem;">Mín</label>
          <input type="number" step="0.01" class="form-control" style="padding:0.25rem; font-size:0.75rem;" 
                 value="${esc.min !== undefined ? esc.min : 0}" data-tier-idx="${idx}" data-field="min">
        </div>
        <div>
          <label style="font-size:0.7rem;">Máx</label>
          <input type="number" step="0.01" class="form-control" style="padding:0.25rem; font-size:0.75rem;" 
                 value="${esc.max !== undefined ? esc.max : 1}" data-tier-idx="${idx}" data-field="max">
        </div>
        <div>
          <label style="font-size:0.7rem;">Impacto %</label>
          <input type="number" step="0.05" class="form-control" style="padding:0.25rem; font-size:0.75rem;" 
                 value="${esc.impacto !== undefined ? esc.impacto : 1}" data-tier-idx="${idx}" data-field="impacto">
        </div>
      </div>
    `;
    
    tierDiv.querySelectorAll("input").forEach(input => {
      input.addEventListener("input", (e) => {
        const tIdx = parseInt(e.target.dataset.tierIdx);
        const fld = e.target.dataset.field;
        currentCampaign.umbrales.escalones[tIdx][fld] = parseFloat(e.target.value) || 0;
        recalculateAll();
      });
    });
    
    tiersContainer.appendChild(tierDiv);
  });
  
  const modsContainer = document.getElementById("mods-container");
  modsContainer.innerHTML = "";
  
  mods.forEach((mod, idx) => {
    const mDiv = document.createElement("div");
    mDiv.style.marginBottom = "0.5rem";
    mDiv.innerHTML = `
      <label style="font-size:0.75rem; font-weight:700;">${mod.kpi}</label>
      <div class="row-inputs">
        <div>
          <label style="font-size:0.65rem;">Tolerancia</label>
          <input type="number" step="0.005" class="form-control" style="padding:0.25rem; font-size:0.75rem;" 
                 value="${mod.min !== undefined ? mod.min : (mod.max || 0)}" data-mod-idx="${idx}" data-field="limit">
        </div>
        <div>
          <label style="font-size:0.65rem;">Impacto Penalización</label>
          <input type="number" step="0.05" class="form-control" style="padding:0.25rem; font-size:0.75rem;" 
                 value="${mod.impacto !== undefined ? mod.impacto : 0}" data-mod-idx="${idx}" data-field="impacto">
        </div>
      </div>
    `;
    
    mDiv.querySelectorAll("input").forEach(input => {
      input.addEventListener("input", (e) => {
        const mIdx = parseInt(e.target.dataset.modIdx);
        const fld = e.target.dataset.field;
        const val = parseFloat(e.target.value) || 0;
        if (fld === "impacto") {
          currentCampaign.modificadores[mIdx].impacto = val;
        } else {
          currentCampaign.modificadores[mIdx].min = val;
        }
        recalculateAll();
      });
    });
    
    modsContainer.appendChild(mDiv);
  });
  
  const ventasContainer = document.getElementById("ventas-container");
  ventasContainer.innerHTML = "";
  
  pagos.forEach((p, idx) => {
    const sDiv = document.createElement("div");
    sDiv.className = "sale-item";
    sDiv.innerHTML = `
      <span class="sale-name">${p.concepto.replace('_VDF', '').replace('Ventas ', '').replace('Color x ', '')}</span>
      <input type="number" step="500" class="sale-input" value="${p.valor || 0}" data-sale-idx="${idx}">
    `;
    
    sDiv.querySelector("input").addEventListener("input", (e) => {
      const sIdx = parseInt(e.target.dataset.saleIdx);
      currentCampaign.pagos_unitarios[sIdx].valor = parseFloat(e.target.value) || 0;
      recalculateAll();
    });
    
    ventasContainer.appendChild(sDiv);
  });
}

function populateSupervisorFilter() {
  const supervisors = new Set();
  currentAgents.forEach(ag => {
    const sup = ag["Coordinador"] || ag["Supervisor"] || ag["SUPERVISOR"];
    if (sup && sup.trim()) supervisors.add(sup.trim());
  });
  
  const select = document.getElementById("supervisor-filter");
  select.innerHTML = '<option value="">Todos los Coordinadores</option>';
  Array.from(supervisors).sort().forEach(sup => {
    const opt = document.createElement("option");
    opt.value = sup;
    opt.textContent = sup;
    select.appendChild(opt);
  });
}

// -------------------------------------------------------------
// CORE MATHEMATICAL RECALCULATION & DUPLICITY ENGINE
// -------------------------------------------------------------
function recalculateAll() {
  if (!currentCampaign) return;
  
  const bonoBase = parseFloat(currentCampaign.metadata?.bono_base) || 263400;
  const gw = currentCampaign.gateway || {};
  const umbrales = currentCampaign.umbrales?.escalones || [];
  const umbralKpi = currentCampaign.umbrales?.kpi || "FCR7D_VDF";
  const mods = currentCampaign.modificadores || [];
  
  const pagosMap = {};
  (currentCampaign.pagos_unitarios || []).forEach(p => {
    const key = p.concepto.toLowerCase().trim();
    pagosMap[key] = parseFloat(p.valor) || 0;
  });
  
  let totalBolsa = 0;
  let countComisionantes = 0;
  
  calculatedAgents = currentAgents.map((ag, originalIndex) => {
    // Check duplicity across models
    const bms = String(ag["IDBMS"] || ag["ID_BMS"] || ag["IdCCMS"] || "").trim();
    const citrix = String(ag["Citrix"] || "").trim().toLowerCase();
    
    let isDuplicate = false;
    let duplicateAppearances = [];
    
    if (bms && globalDuplicates.duplicates_by_bms[bms]) {
      duplicateAppearances = globalDuplicates.duplicates_by_bms[bms];
      isDuplicate = duplicateAppearances.length > 1;
    } else if (citrix && globalDuplicates.duplicates_by_citrix[citrix]) {
      duplicateAppearances = globalDuplicates.duplicates_by_citrix[citrix];
      isDuplicate = duplicateAppearances.length > 1;
    }
    
    // Gateway Check
    const llamadasVal = ag["Llamadas Contestadas_VDF"] !== undefined ? ag["Llamadas Contestadas_VDF"] : ag[gw.kpi];
    const calidadVal = String(ag["Calidad"] || "").trim().toLowerCase();
    
    let llamadasNum = parseFloat(llamadasVal);
    if (isNaN(llamadasNum)) llamadasNum = 0;
    
    let gatewayPass = true;
    if (gw.operador === "<=") {
      gatewayPass = llamadasNum >= (gw.meta || 280);
    } else if (gw.operador === ">=") {
      gatewayPass = llamadasNum >= (gw.meta || 280);
    }
    
    if (calidadVal === "mala praxis") {
      gatewayPass = false;
    }
    
    const gatewayVal = gatewayPass ? 1 : 0;
    
    // FCR Umbral Check
    let fcrVal = ag[umbralKpi];
    if (fcrVal === undefined || fcrVal === "" || fcrVal === "-") {
      fcrVal = ag["FCR7D_VDF"] || ag["FCR_VDF"] || 0;
    }
    let fcrNum = parseFloat(fcrVal);
    if (isNaN(fcrNum)) fcrNum = 0;
    
    let impactoUmbral = 0;
    for (let u of umbrales) {
      const uMin = parseFloat(u.min);
      if (fcrNum >= uMin) {
        impactoUmbral = parseFloat(u.impacto) || 0;
        break;
      }
    }
    
    const vlrFcr = bonoBase * impactoUmbral;
    const parcialEsquema = vlrFcr * gatewayVal;
    
    // Unit sales commissions
    let vFijo = (parseFloat(ag["Fijo"]) || 0) * (pagosMap["ventas fijo x color_vdf"] || 15000);
    let vMovil = (parseFloat(ag["Movil "] || ag["Movil"]) || 0) * (pagosMap["ventas color x movil _vdf"] || 6000);
    let vTv = (parseFloat(ag["Altas de TV"]) || 0) * (pagosMap["ventas color x altas de tv_vdf"] || 2000);
    let vCanje = (parseFloat(ag["Canje"]) || 0) * (pagosMap["ventas color x canje_vdf"] || 9500);
    let vMig = (parseFloat(ag["Migración pre a pos"]) || 0) * (pagosMap["ventas color x migración pre a pos_vdf"] || 4500);
    let vVfCare = (parseFloat(ag["VF Care"]) || 0) * (pagosMap["ventas color x vf care_vdf"] || 6000);
    let vTvBares = (parseFloat(ag["TV Bares"]) || 0) * (pagosMap["ventas color x tv bares_vdf"] || 40000);
    let vBlindajes = (parseFloat(ag["Blindajes"]) || 0) * (pagosMap["ventas color x blindajes_vdf"] || 1500);
    let vAzul = (parseFloat(ag["Azul Igual a igual"]) || 0) * (pagosMap["ventas azul x igual a igual_vdf"] || 8000);
    let vVerde = (parseFloat(ag["Verde Igual a igual"]) || 0) * (pagosMap["ventas verde x igual a igual_vdf"] || 6000);
    let vAmarillo = (parseFloat(ag["Amarillo Igual a igual"]) || 0) * (pagosMap["ventas amarillo x igual a igual_vdf"] || 4000);
    
    const totalVentas = vFijo + vMovil + vTv + vCanje + vMig + vVfCare + vTvBares + vBlindajes + vAzul + vVerde + vAmarillo;
    
    let prebono = 0;
    if (vlrFcr > 0 && gatewayVal === 1) {
      prebono = parcialEsquema + totalVentas;
    }
    
    let penalizacionMonto = 0;
    let penalizacionesDetalle = [];
    
    mods.forEach(m => {
      let kpiVal = ag[m.kpi];
      if (kpiVal !== undefined && kpiVal !== "" && kpiVal !== "-") {
        let valNum = parseFloat(kpiVal);
        if (!isNaN(valNum)) {
          const limit = parseFloat(m.min !== undefined ? m.min : m.max);
          const imp = parseFloat(m.impacto) || 0;
          
          if (m.kpi.includes("TX") || m.kpi.includes("ABS") || m.kpi.includes("IMPROCEDENCIA")) {
            if (valNum > limit) {
              const penVal = parcialEsquema * imp;
              penalizacionMonto += penVal;
              penalizacionesDetalle.push(`${m.kpi}: ${(imp * 100).toFixed(0)}%`);
            }
          } else if (m.kpi.includes("Delta")) {
            if (valNum < limit) {
              const penVal = parcialEsquema * imp;
              penalizacionMonto += penVal;
              penalizacionesDetalle.push(`${m.kpi}: ${(imp * 100).toFixed(0)}%`);
            }
          }
        }
      }
    });
    
    let bonoFinal = prebono + penalizacionMonto;
    if (bonoFinal < 0) bonoFinal = 0;
    
    if (bonoFinal > 0) {
      countComisionantes++;
      totalBolsa += bonoFinal;
    }
    
    return {
      ...ag,
      _original_index: originalIndex,
      _is_duplicate: isDuplicate,
      _duplicate_info: duplicateAppearances,
      _calc_gateway_pass: gatewayPass,
      _calc_fcr: fcrNum,
      _calc_esquema: parcialEsquema,
      _calc_ventas: totalVentas,
      _calc_prebono: prebono,
      _calc_penalizacion: penalizacionMonto,
      _calc_pen_detalle: penalizacionesDetalle.join(", "),
      _calc_bono_final: bonoFinal
    };
  });
  
  const totalAgentes = calculatedAgents.length;
  const pctComisionantes = totalAgentes > 0 ? (countComisionantes / totalAgentes * 100).toFixed(1) : 0;
  const promedioBono = countComisionantes > 0 ? Math.round(totalBolsa / countComisionantes) : 0;
  
  document.getElementById("kpi-headcount").textContent = totalAgentes;
  document.getElementById("kpi-comisionantes").textContent = `${countComisionantes} (${pctComisionantes}%)`;
  document.getElementById("kpi-bolsa-total").textContent = formatCOP(totalBolsa);
  document.getElementById("kpi-promedio").textContent = formatCOP(promedioBono);
  
  filterAndRenderTable();
}

function filterAndRenderTable() {
  const searchText = (document.getElementById("search-input").value || "").toLowerCase().trim();
  const selectedSup = (document.getElementById("supervisor-filter").value || "").trim();
  const selectedStatus = document.getElementById("status-filter").value;
  
  const filtered = calculatedAgents.filter(ag => {
    const name = String(ag["Agente"] || ag["Nombre"] || ag["NOMBRE"] || "").toLowerCase();
    const bms = String(ag["IDBMS"] || ag["ID_BMS"] || ag["IdCCMS"] || "").toLowerCase();
    const citrix = String(ag["Citrix"] || "").toLowerCase();
    
    if (searchText && !name.includes(searchText) && !bms.includes(searchText) && !citrix.includes(searchText)) {
      return false;
    }
    
    const sup = String(ag["Coordinador"] || ag["Supervisor"] || ag["SUPERVISOR"] || "").trim();
    if (selectedSup && sup !== selectedSup) {
      return false;
    }
    
    if (selectedStatus === "comisionantes" && ag._calc_bono_final <= 0) return false;
    if (selectedStatus === "bloqueados" && ag._calc_gateway_pass) return false;
    if (selectedStatus === "penalizados" && ag._calc_penalizacion >= 0) return false;
    if (selectedStatus === "duplicados" && !ag._is_duplicate) return false;
    
    return true;
  });
  
  renderTableRows(filtered);
}

function renderTableRows(agents) {
  const tbody = document.getElementById("agents-table-body");
  tbody.innerHTML = "";
  
  document.getElementById("table-count-label").textContent = `Mostrando ${agents.length} de ${calculatedAgents.length} agentes`;
  
  if (agents.length === 0) {
    tbody.innerHTML = `<tr><td colspan="11" style="text-align:center; padding:2rem; color:#94a3b8;">No se encontraron registros coincidentes</td></tr>`;
    return;
  }
  
  agents.forEach(ag => {
    const tr = document.createElement("tr");
    if (ag._calc_bono_final > 0) tr.classList.add("commissioning");
    if (ag._is_duplicate) tr.classList.add("is-duplicate");
    
    const name = ag["Agente"] || ag["Nombre"] || ag["NOMBRE"] || "N/A";
    const bms = ag["IDBMS"] || ag["ID_BMS"] || ag["IdCCMS"] || "-";
    const sup = ag["Coordinador"] || ag["Supervisor"] || ag["SUPERVISOR"] || "-";
    const split = ag["Split"] || ag["LOB"] || "-";
    const llamadas = ag["Llamadas Contestadas_VDF"] || "-";
    const fcr = ag["FCR7D_VDF"] || ag["FCR_VDF"] || 0;
    
    let dupBadgeHtml = "";
    if (ag._is_duplicate) {
      const dupModels = ag._duplicate_info.map(d => `${d.campaign_title} (${d.coordinador})`).join(" &bull; ");
      dupBadgeHtml = `
        <span class="badge-duplicate" title="Aparece duplicado en: ${dupModels}" onclick="showDuplicateDetail('${bms || ag.Citrix}')">
          ⚠️ DUPLICADO
        </span>
      `;
    }
    
    tr.innerHTML = `
      <td>
        <strong>${name}</strong>${dupBadgeHtml}
        <br><span style="font-size:0.75rem; color:#64748b;">${ag["Citrix"] || ""}</span>
      </td>
      <td><code>${bms}</code></td>
      <td><strong>${sup}</strong></td>
      <td><span class="badge-tag">${split}</span></td>
      <td style="text-align:center;">
        <span class="badge-status ${ag._calc_gateway_pass ? 'badge-pass' : 'badge-fail'}">
          ${ag._calc_gateway_pass ? 'CUMPLE' : 'BLOQUEADO'}
        </span>
        <br><span style="font-size:0.7rem; color:#64748b;">(${llamadas} ll.)</span>
      </td>
      <td style="text-align:right;">${(parseFloat(fcr) * 100).toFixed(1)}%</td>
      <td style="text-align:right;" class="currency">${formatCOP(ag._calc_esquema)}</td>
      <td style="text-align:right;" class="currency">${formatCOP(ag._calc_ventas)}</td>
      <td style="text-align:right;" class="currency ${ag._calc_penalizacion < 0 ? 'text-danger' : ''}">
        ${ag._calc_penalizacion < 0 ? formatCOP(ag._calc_penalizacion) : '-'}
      </td>
      <td style="text-align:right;" class="${ag._calc_bono_final > 0 ? 'bonus-final' : 'bonus-zero'}">
        ${formatCOP(ag._calc_bono_final)}
      </td>
      <td style="text-align:center; white-space:nowrap;">
        <button class="action-btn" title="Editar datos o reasignar coordinador" onclick="openEditAgentModal(${ag._original_index})">✏️</button>
        <button class="action-btn" title="Quitar de este modelo" onclick="confirmRemoveAgent(${ag._original_index})">🗑️</button>
      </td>
    `;
    
    tbody.appendChild(tr);
  });
}

// -------------------------------------------------------------
// DUPLICATE INSPECTION & MANAGEMENT
// -------------------------------------------------------------
function showDuplicateDetail(key) {
  const bmsApp = globalDuplicates.duplicates_by_bms[key];
  const citrixApp = globalDuplicates.duplicates_by_citrix[key.toLowerCase()];
  const apps = bmsApp || citrixApp || [];
  
  if (apps.length === 0) return;
  
  let msg = `⚠️ EL AGENTE "${apps[0].name}" APARECE DUPLICADO EN ${apps.length} MODELOS:\n\n`;
  apps.forEach((a, i) => {
    msg += `${i+1}. Modelo: ${a.campaign_title}\n   Coordinador: ${a.coordinador}\n\n`;
  });
  msg += `Puedes quitarlo de este modelo con el botón 🗑️ de la tabla para resolver la duplicidad.`;
  alert(msg);
}

function openDuplicatesModal() {
  const content = document.getElementById("duplicates-modal-content");
  content.innerHTML = "";
  
  if (globalDuplicates.total_duplicates === 0) {
    content.innerHTML = `<div style="text-align:center; padding:2rem; color:#10b981;">🎉 ¡Excelente! No se detectaron agentes duplicados en ninguno de los modelos del sistema.</div>`;
  } else {
    content.innerHTML = `
      <p style="font-size:0.85rem; color:#475569; margin-bottom:1rem;">
        Se encontraron <strong>${globalDuplicates.total_duplicates}</strong> agentes que figuran en más de un modelo simultáneamente. Revisa en qué campaña y coordinador se encuentran registrados:
      </p>
    `;
    
    globalDuplicates.duplicate_list.forEach((dup, idx) => {
      const box = document.createElement("div");
      box.className = "dup-conflict-box";
      
      let tagHtml = dup.appearances.map(app => `
        <div class="dup-tag-item">
          <div>
            <strong>${app.campaign_title}</strong>
            <span style="color:#64748b; font-size:0.75rem;"> &bull; Coordinador: ${app.coordinador}</span>
          </div>
          <button class="btn btn-secondary" style="padding:0.2rem 0.5rem; font-size:0.72rem;" onclick="closeModal('modal-duplicates-list'); loadCampaign('${app.campaign_id}')">
            Ir al Modelo
          </button>
        </div>
      `).join("");
      
      box.innerHTML = `
        <div class="dup-conflict-header">
          <span>⚠️ ${dup.agent_name} (${dup.key_type}: ${dup.key_value}) &bull; En ${dup.count} Modelos</span>
        </div>
        <div class="dup-tag-list">
          ${tagHtml}
        </div>
      `;
      content.appendChild(box);
    });
  }
  
  openModal("modal-duplicates-list");
}

// -------------------------------------------------------------
// ADD AGENT LOGIC (WITH REAL-TIME DUPLICATE DETECTION)
// -------------------------------------------------------------
function openAddAgentModal() {
  document.getElementById("form-add-agent").reset();
  document.getElementById("add-agent-dup-alert").style.display = "none";
  document.getElementById("add-transfer-from-id").value = "";
  document.getElementById("check-transfer-agent").checked = false;
  
  // Default coordinator from active filter if any
  const supFilter = document.getElementById("supervisor-filter").value;
  if (supFilter) {
    document.getElementById("add-coordinador").value = supFilter;
  }
  
  openModal("modal-add-agent");
}

function checkAgentDuplicityLive(bms, citrix) {
  bms = (bms || "").trim();
  citrix = (citrix || "").trim().toLowerCase();
  
  const alertBox = document.getElementById("add-agent-dup-alert");
  const alertDesc = document.getElementById("add-agent-dup-desc");
  const transferIdInput = document.getElementById("add-transfer-from-id");
  
  let foundInCampaign = null;
  let foundCoord = "";
  let foundName = "";
  
  // Search in global duplicates map or search
  if (bms && globalDuplicates.duplicates_by_bms[bms]) {
    const apps = globalDuplicates.duplicates_by_bms[bms];
    foundInCampaign = apps[0].campaign_id;
    foundCoord = apps[0].coordinador;
    foundName = apps[0].name;
  } else if (citrix && globalDuplicates.duplicates_by_citrix[citrix]) {
    const apps = globalDuplicates.duplicates_by_citrix[citrix];
    foundInCampaign = apps[0].campaign_id;
    foundCoord = apps[0].coordinador;
    foundName = apps[0].name;
  }
  
  if (foundInCampaign) {
    alertBox.style.display = "block";
    alertDesc.innerHTML = `El agente <strong>${foundName}</strong> ya se encuentra registrado en el modelo <strong>${foundInCampaign}</strong> con el coordinador <strong>${foundCoord}</strong>.<br>Si seleccionas transferir, se desvinculará de ese modelo para asignarlo al tuyo.`;
    transferIdInput.value = foundInCampaign;
  } else {
    alertBox.style.display = "none";
    transferIdInput.value = "";
  }
}

async function submitAddAgent() {
  const nombre = document.getElementById("add-nombre").value.trim();
  const bms = document.getElementById("add-bms").value.trim();
  const citrix = document.getElementById("add-citrix").value.trim();
  const coord = document.getElementById("add-coordinador").value.trim();
  const split = document.getElementById("add-split").value.trim() || currentCampaign.metadata?.sublob || "General";
  
  if (!nombre || !bms || !citrix || !coord) {
    alert("Por favor completa los campos obligatorios (*)");
    return;
  }
  
  const doTransfer = document.getElementById("check-transfer-agent").checked;
  const transferFrom = doTransfer ? document.getElementById("add-transfer-from-id").value : null;
  
  const newAgent = {
    "Antigüedad": currentCampaign.metadata?.antiguedad || "Todas",
    "Agente": nombre,
    "IDBMS": bms,
    "Citrix": citrix,
    "Coordinador": coord,
    "Split": split,
    "LOB": currentCampaign.metadata?.lob || "MASS_NLM",
    "Calidad": document.getElementById("add-calidad").value,
    "Llamadas Contestadas_VDF": parseFloat(document.getElementById("add-llamadas").value) || 0,
    "FCR7D_VDF": parseFloat(document.getElementById("add-fcr").value) || 0,
    "% ABS _Acido_VDF": parseFloat(document.getElementById("add-abs").value) || 0,
    "TX_VDF": parseFloat(document.getElementById("add-tx").value) || 0,
    "Delta_VDF": parseFloat(document.getElementById("add-delta").value) || 0,
    "Fijo": parseFloat(document.getElementById("add-v-fijo").value) || 0,
    "Movil ": parseFloat(document.getElementById("add-v-movil").value) || 0,
    "Altas de TV": parseFloat(document.getElementById("add-v-tv").value) || 0,
    "Canje": parseFloat(document.getElementById("add-v-canje").value) || 0
  };
  
  try {
    const res = await fetch("/api/agents/add", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        campaign_id: currentCampaign.id,
        agent_data: newAgent,
        transfer_from: transferFrom
      })
    });
    
    const data = await res.json();
    closeModal("modal-add-agent");
    showToast(data.message);
    loadCampaign(currentCampaign.id);
  } catch (err) {
    console.error(err);
    showToast("Error al agregar el agente", "error");
  }
}

// -------------------------------------------------------------
// EDIT AGENT / REASSIGN COORDINATOR
// -------------------------------------------------------------
function openEditAgentModal(originalIndex) {
  const ag = currentAgents[originalIndex];
  if (!ag) return;
  
  document.getElementById("edit-agent-index").value = originalIndex;
  document.getElementById("edit-nombre").value = ag["Agente"] || ag["Nombre"] || "";
  document.getElementById("edit-bms").value = ag["IDBMS"] || ag["ID_BMS"] || "";
  document.getElementById("edit-citrix").value = ag["Citrix"] || "";
  document.getElementById("edit-coordinador").value = ag["Coordinador"] || ag["Supervisor"] || "";
  document.getElementById("edit-split").value = ag["Split"] || "";
  document.getElementById("edit-llamadas").value = ag["Llamadas Contestadas_VDF"] || 0;
  document.getElementById("edit-fcr").value = ag["FCR7D_VDF"] || ag["FCR_VDF"] || 0;
  document.getElementById("edit-calidad").value = (ag["Calidad"] === "Mala Praxis") ? "Mala Praxis" : "Cumple";
  
  openModal("modal-edit-agent");
}

async function submitEditAgent() {
  const originalIndex = parseInt(document.getElementById("edit-agent-index").value);
  if (isNaN(originalIndex)) return;
  
  const updatedFields = {
    "Agente": document.getElementById("edit-nombre").value.trim(),
    "IDBMS": document.getElementById("edit-bms").value.trim(),
    "Citrix": document.getElementById("edit-citrix").value.trim(),
    "Coordinador": document.getElementById("edit-coordinador").value.trim(),
    "Split": document.getElementById("edit-split").value.trim(),
    "Llamadas Contestadas_VDF": parseFloat(document.getElementById("edit-llamadas").value) || 0,
    "FCR7D_VDF": parseFloat(document.getElementById("edit-fcr").value) || 0,
    "Calidad": document.getElementById("edit-calidad").value
  };
  
  try {
    const res = await fetch("/api/agents/update", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        campaign_id: currentCampaign.id,
        agent_index: originalIndex,
        updated_fields: updatedFields
      })
    });
    
    closeModal("modal-edit-agent");
    showToast("¡Agente y Coordinador actualizados!");
    loadCampaign(currentCampaign.id);
  } catch (err) {
    console.error(err);
    showToast("Error al actualizar el agente", "error");
  }
}

async function confirmRemoveAgent(originalIndex) {
  const ag = currentAgents[originalIndex];
  const name = ag ? (ag["Agente"] || ag["Nombre"]) : "este agente";
  
  if (!confirm(`¿Estás seguro de que deseas quitar al agente "${name}" de este modelo?\n(Esta acción no lo elimina del sistema, solo lo remueve de esta campaña)`)) {
    return;
  }
  
  try {
    const res = await fetch("/api/agents/remove", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        campaign_id: currentCampaign.id,
        agent_index: originalIndex
      })
    });
    const data = await res.json();
    showToast(data.message);
    loadCampaign(currentCampaign.id);
  } catch (err) {
    console.error(err);
    showToast("Error al remover el agente", "error");
  }
}

async function saveCurrentModel() {
  if (!currentCampaign) return;
  try {
    const res = await fetch(`/api/save-model/${currentCampaign.id}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...currentCampaign,
        agentes: currentAgents
      })
    });
    const data = await res.json();
    document.getElementById("badge-modified").style.display = "inline-block";
    showToast("¡Modelo y asignaciones guardadas exitosamente!");
  } catch (err) {
    console.error(err);
    showToast("Error al guardar el modelo", "error");
  }
}

async function resetCurrentModel() {
  if (!currentCampaign || !confirm("¿Deseas restaurar este modelo y sus agentes a los valores originales del Excel?")) return;
  try {
    await fetch(`/api/reset-model/${currentCampaign.id}`, { method: "POST" });
    loadCampaign(currentCampaign.id);
    showToast("Modelo restaurado a los valores originales de Excel.");
  } catch (err) {
    console.error(err);
    showToast("Error al restaurar el modelo", "error");
  }
}

async function exportToExcel() {
  if (!calculatedAgents || calculatedAgents.length === 0) return;
  
  try {
    showToast("Generando archivo Excel...");
    
    const exportList = calculatedAgents.map(ag => ({
      "Antiguedad": ag["Antigüedad"] || ag["Antiguedad"] || "",
      "Agente": ag["Agente"] || ag["Nombre"] || "",
      "IDBMS": ag["IDBMS"] || ag["ID_BMS"] || "",
      "Citrix": ag["Citrix"] || "",
      "Coordinador": ag["Coordinador"] || ag["Supervisor"] || "",
      "Split": ag["Split"] || "",
      "Llamadas_Contestadas": ag["Llamadas Contestadas_VDF"] || 0,
      "FCR7D": ag["FCR7D_VDF"] || ag["FCR_VDF"] || 0,
      "Gateway_Liberado": ag._calc_gateway_pass ? "SI" : "NO",
      "Es_Duplicado": ag._is_duplicate ? "SI (Conflicto)" : "NO",
      "Parcial_Esquema_COP": ag._calc_esquema,
      "Total_Ventas_COP": ag._calc_ventas,
      "Prebono_COP": ag._calc_prebono,
      "Penalizaciones_COP": ag._calc_penalizacion,
      "Bono_Final_COP": ag._calc_bono_final
    }));
    
    const res = await fetch("/api/export-excel", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title: currentCampaign.title || "Liquidacion_MyBono",
        agents: exportList
      })
    });
    
    const blob = await res.blob();
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${currentCampaign.id}_Liquidacion_Recalculada.xlsx`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    showToast("¡Excel descargado exitosamente!");
  } catch (err) {
    console.error(err);
    showToast("Error al exportar a Excel", "error");
  }
}

function showToast(msg, type = "success") {
  let toast = document.getElementById("toast");
  if (!toast) {
    toast = document.createElement("div");
    toast.id = "toast";
    toast.style.position = "fixed";
    toast.style.bottom = "20px";
    toast.style.right = "20px";
    toast.style.padding = "0.75rem 1.5rem";
    toast.style.background = "#1e293b";
    toast.style.color = "white";
    toast.style.borderRadius = "8px";
    toast.style.fontSize = "0.9rem";
    toast.style.fontWeight = "600";
    toast.style.boxShadow = "0 4px 12px rgba(0,0,0,0.15)";
    toast.style.zIndex = "9999";
    toast.style.transition = "all 0.3s ease";
    document.body.appendChild(toast);
  }
  
  toast.textContent = msg;
  toast.style.background = type === "error" ? "#ef4444" : "#10b981";
  toast.style.opacity = "1";
  toast.style.transform = "translateY(0)";
  
  setTimeout(() => {
    toast.style.opacity = "0";
    toast.style.transform = "translateY(10px)";
  }, 3500);
}
