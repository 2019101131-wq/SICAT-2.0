/**
 * ═══════════════════════════════════════════════════════════════════
 * TRITICUM HMI — app.js
 * Sistema de Control de Acondicionamiento de Trigo
 * Base de datos: JSONBin.io REST API (persistencia cloud, multiusuario)
 * ═══════════════════════════════════════════════════════════════════
 */

'use strict';

/* ═══════════════════════════════════════════════════════════════════
   1. CONFIGURACIÓN Y ESTADO GLOBAL
═══════════════════════════════════════════════════════════════════ */

const JSONBIN_BASE = 'https://api.jsonbin.io/v3';

// Config se guarda en sessionStorage (solo para UX: no datos persistentes críticos)
// El binId y apiKey se guardan en sessionStorage para comodidad en la sesión
const CFG_KEY = 'triticum_cfg';

let cfg = loadCfg();             // { apiKey, binId }
let allRecords = [];             // Registros cargados desde la BD
let filteredRecords = [];        // Vista filtrada
let syncInterval = null;         // Handle del intervalo de sync
let pendingModalAction = null;   // Acción pendiente de confirmación

/* ═══════════════════════════════════════════════════════════════════
   2. ARRANQUE
═══════════════════════════════════════════════════════════════════ */

document.addEventListener('DOMContentLoaded', () => {
  startClock();
  initFormListeners();
  setDefaultDate();

  if (cfg.apiKey && cfg.binId) {
    loadData();
    startAutoSync();
  } else {
    setDbStatus('offline', 'Sin configurar');
    showSection('config');
    // Sugerencia al usuario
    toast('Configure la base de datos en la sección Configuración', 'info', 6000);
  }

  // Restaurar inputs config
  if (cfg.apiKey) document.getElementById('cfgApiKey').value = cfg.apiKey;
  if (cfg.binId)  document.getElementById('cfgBinId').value  = cfg.binId;
});

/* ═══════════════════════════════════════════════════════════════════
   3. RELOJ EN VIVO
═══════════════════════════════════════════════════════════════════ */

function startClock() {
  function tick() {
    const now = new Date();
    document.getElementById('liveClock').textContent =
      now.toLocaleTimeString('es-PE', { hour12: false });
    document.getElementById('liveDate').textContent =
      now.toLocaleDateString('es-PE', { day:'2-digit', month:'2-digit', year:'numeric' });
  }
  tick();
  setInterval(tick, 1000);
}

/* ═══════════════════════════════════════════════════════════════════
   4. CONFIGURACIÓN — JSONBin
═══════════════════════════════════════════════════════════════════ */

function loadCfg() {
  try {
    const raw = sessionStorage.getItem(CFG_KEY);
    return raw ? JSON.parse(raw) : { apiKey: '', binId: '' };
  } catch { return { apiKey: '', binId: '' }; }
}

function saveCfg(data) {
  cfg = data;
  try { sessionStorage.setItem(CFG_KEY, JSON.stringify(cfg)); } catch {}
}

/**
 * Guarda o crea el Bin en JSONBin.io
 */
async function saveConfig() {
  const apiKey = document.getElementById('cfgApiKey').value.trim();
  const binIdInput = document.getElementById('cfgBinId').value.trim();

  if (!apiKey) {
    showConfigStatus('Ingrese su X-Master-Key', 'err');
    return;
  }

  showConfigStatus('Conectando con JSONBin.io...', 'info');

  try {
    let binId = binIdInput;

    if (!binId) {
      // Crear Bin nuevo
      const res = await fetch(`${JSONBIN_BASE}/b`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Master-Key': apiKey,
          'X-Bin-Name': 'TriticulumHMI',
          'X-Bin-Private': 'false'
        },
        body: JSON.stringify({ records: [] })
      });
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.message || `HTTP ${res.status}`);
      }
      const data = await res.json();
      binId = data.metadata.id;
      document.getElementById('cfgBinId').value = binId;
      showConfigStatus(`✓ Bin creado: ${binId}`, 'ok');
    }

    saveCfg({ apiKey, binId });
    showConfigStatus(`✓ Conectado — Bin: ${binId}`, 'ok');
    setDbStatus('online', 'Conectado');
    toast('Base de datos configurada correctamente', 'success');

    await loadData();
    startAutoSync();

  } catch (e) {
    showConfigStatus(`✗ Error: ${e.message}`, 'err');
    setDbStatus('offline', 'Error de conexión');
    toast(`Error de conexión: ${e.message}`, 'error');
  }
}

async function testConnection() {
  if (!cfg.apiKey || !cfg.binId) {
    showConfigStatus('Configure la clave y el Bin ID primero', 'err');
    return;
  }
  showConfigStatus('Probando conexión...', 'info');
  try {
    const res = await fetch(`${JSONBIN_BASE}/b/${cfg.binId}/latest`, {
      headers: { 'X-Master-Key': cfg.apiKey }
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    const count = data.record?.records?.length ?? 0;
    showConfigStatus(`✓ Conexión OK — ${count} registros en BD`, 'ok');
    toast('Conexión exitosa', 'success');
  } catch (e) {
    showConfigStatus(`✗ Fallo: ${e.message}`, 'err');
    toast('Fallo de conexión', 'error');
  }
}

function showConfigStatus(msg, type) {
  const el = document.getElementById('configStatus');
  el.textContent = msg;
  el.className = `config-status ${type}`;
}

/* ═══════════════════════════════════════════════════════════════════
   5. CRUD — BASE DE DATOS (JSONBin REST API)
═══════════════════════════════════════════════════════════════════ */

/**
 * Lee todos los registros del Bin
 */
async function loadData() {
  if (!cfg.apiKey || !cfg.binId) return;

  setDbStatus('syncing', 'Sincronizando...');
  try {
    const res = await fetch(`${JSONBIN_BASE}/b/${cfg.binId}/latest`, {
      headers: { 'X-Master-Key': cfg.apiKey }
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();

    allRecords = Array.isArray(data.record?.records) ? data.record.records : [];

    renderDashboard();
    renderMainTable();
    updateKPIs();
    checkAlerts();
    updateSyncTime();
    setDbStatus('online', 'Conectado');
    updateInfoPanel();

  } catch (e) {
    setDbStatus('offline', 'Sin conexión');
    toast(`Error al cargar datos: ${e.message}`, 'error');
  }
}

/**
 * Escribe todos los registros al Bin (sobreescribe)
 */
async function writeData() {
  if (!cfg.apiKey || !cfg.binId) {
    toast('Configure la base de datos primero', 'warning');
    showSection('config');
    return false;
  }
  try {
    const res = await fetch(`${JSONBIN_BASE}/b/${cfg.binId}`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        'X-Master-Key': cfg.apiKey
      },
      body: JSON.stringify({ records: allRecords })
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    updateSyncTime();
    setDbStatus('online', 'Conectado');
    return true;
  } catch (e) {
    setDbStatus('offline', 'Error escritura');
    toast(`Error al guardar: ${e.message}`, 'error');
    return false;
  }
}

/* ── SAVE / UPDATE ───────────────────────────────────────────────── */

async function saveRecord() {
  // Validar campos
  const fields = ['fFecha','fCodigo','fTipo','fCantidad','fTurno','fHoraInicio','fOperador'];
  let valid = true;
  fields.forEach(id => {
    const el = document.getElementById(id);
    if (!el.value.trim()) { el.classList.add('error'); valid = false; }
    else el.classList.remove('error');
  });
  if (!valid) { toast('Complete todos los campos obligatorios', 'warning'); return; }

  const editingId = document.getElementById('editingId').value;
  const record = buildRecord(editingId || generateId());

  setSubmitLoading(true);

  if (editingId) {
    // Edición
    const idx = allRecords.findIndex(r => r.id === editingId);
    if (idx !== -1) allRecords[idx] = record;
  } else {
    // Nuevo
    allRecords.push(record);
  }

  const ok = await writeData();
  setSubmitLoading(false);

  if (ok) {
    toast(editingId ? 'Registro actualizado ✓' : 'Registro guardado ✓', 'success');
    resetForm();
    renderDashboard();
    renderMainTable();
    updateKPIs();
    checkAlerts();
    showSection('tabla');
  }
}

/* ── DELETE INDIVIDUAL ───────────────────────────────────────────── */

function deleteRecord(id) {
  const rec = allRecords.find(r => r.id === id);
  if (!rec) return;
  showModal(
    'Eliminar Registro',
    `¿Eliminar el registro <strong>${rec.codigo}</strong> (${rec.tipo})?<br>Esta acción es irreversible.`,
    async () => {
      allRecords = allRecords.filter(r => r.id !== id);
      const ok = await writeData();
      if (ok) {
        toast('Registro eliminado', 'success');
        renderDashboard();
        renderMainTable();
        updateKPIs();
        checkAlerts();
      }
    }
  );
}

/* ── EDIT ────────────────────────────────────────────────────────── */

function editRecord(id) {
  const rec = allRecords.find(r => r.id === id);
  if (!rec) return;

  // Rellenar formulario
  document.getElementById('fFecha').value      = rec.fecha;
  document.getElementById('fCodigo').value     = rec.codigo;
  document.getElementById('fTipo').value       = rec.tipo;
  document.getElementById('fCantidad').value   = rec.cantidadInicial;
  document.getElementById('fTurno').value      = rec.turno;
  document.getElementById('fHoraInicio').value = rec.horaInicio;
  document.getElementById('fHoraFin').value    = rec.horaFin || '';
  document.getElementById('fOperador').value   = rec.operador;
  document.getElementById('fConsumo').value    = rec.consumo || '';
  document.getElementById('fObs').value        = rec.observaciones || '';
  document.getElementById('editingId').value   = rec.id;

  document.getElementById('formTitle').textContent    = 'EDITAR REGISTRO DE ACONDICIONAMIENTO';
  document.getElementById('submitBtnText').textContent = 'Actualizar Registro';

  updateCalcPreview();
  showSection('registro');
}

/* ── CLEAR ALL ───────────────────────────────────────────────────── */

function clearAll() {
  showModal(
    'Limpiar Todos los Registros',
    '¿Está seguro que desea eliminar <strong>TODOS</strong> los registros?<br>Esta acción es irreversible y borrará el historial completo.',
    async () => {
      allRecords = [];
      const ok = await writeData();
      if (ok) {
        toast('Todos los registros eliminados', 'success');
        renderDashboard();
        renderMainTable();
        updateKPIs();
        checkAlerts();
      }
    }
  );
}

/* ═══════════════════════════════════════════════════════════════════
   6. LÓGICA DE NEGOCIO — CÁLCULOS
═══════════════════════════════════════════════════════════════════ */

/**
 * Calcula horas acondicionadas desde horaInicio hasta ahora (o horaFin)
 */
function calcHorasAcondicionadas(horaInicio, horaFin) {
  const inicio = new Date(horaInicio);
  const fin    = horaFin ? new Date(horaFin) : new Date();
  if (isNaN(inicio) || isNaN(fin)) return 0;
  const diff = (fin - inicio) / 3600000; // ms → horas
  return Math.max(0, diff);
}

/**
 * Determina el estado según las horas
 */
function calcEstado(horasAcondicionadas, horaInicio) {
  if (!horaInicio) return 'Pendiente';
  const h = horasAcondicionadas;
  if (h === 0)       return 'Pendiente';
  if (h < 24)        return 'En acondicionamiento';
  if (h === 24)      return 'Listo para molienda';
  if (h > 24 && h <= 36) return 'Acondicionado +24h';
  if (h > 36)        return 'Vencido';
  return 'Pendiente';
}

/**
 * Construye el objeto completo de un registro
 */
function buildRecord(id) {
  const cantidadInicial = parseFloat(document.getElementById('fCantidad').value) || 0;
  const consumo         = parseFloat(document.getElementById('fConsumo').value)  || 0;
  const horaInicio      = document.getElementById('fHoraInicio').value;
  const horaFin         = document.getElementById('fHoraFin').value;

  const horasAcondicionadas = calcHorasAcondicionadas(horaInicio, horaFin);
  const stockActual         = cantidadInicial - consumo;
  const diferencia          = stockActual - cantidadInicial;
  const tiempoRestante      = Math.max(0, 24 - horasAcondicionadas);
  const estado              = calcEstado(horasAcondicionadas, horaInicio);

  return {
    id,
    fecha:            document.getElementById('fFecha').value,
    codigo:           document.getElementById('fCodigo').value.trim(),
    tipo:             document.getElementById('fTipo').value,
    cantidadInicial,
    turno:            document.getElementById('fTurno').value,
    horaInicio,
    horaFin:          horaFin || null,
    operador:         document.getElementById('fOperador').value.trim(),
    consumo,
    observaciones:    document.getElementById('fObs').value.trim(),
    horasAcondicionadas,
    tiempoRestante,
    stockActual,
    diferencia,
    estado,
    creadoEn:         new Date().toISOString()
  };
}

/**
 * Re-calcula dinámicamente campos calculados para un registro existente
 * (llamado al renderizar, para actualizar estados en tiempo real)
 */
function recalcRecord(rec) {
  const h = calcHorasAcondicionadas(rec.horaInicio, rec.horaFin);
  return {
    ...rec,
    horasAcondicionadas: h,
    tiempoRestante: Math.max(0, 24 - h),
    stockActual:    rec.cantidadInicial - (rec.consumo || 0),
    diferencia:     -(rec.consumo || 0),
    estado:         calcEstado(h, rec.horaInicio)
  };
}

/* ═══════════════════════════════════════════════════════════════════
   7. RENDER — DASHBOARD
═══════════════════════════════════════════════════════════════════ */

function renderDashboard() {
  const tbody = document.getElementById('dashboardBody');
  if (!allRecords.length) {
    tbody.innerHTML = '<tr><td colspan="8" class="empty-state">Sin registros en la base de datos.</td></tr>';
    return;
  }

  // Solo mostrar registros activos (en proceso o recientes)
  const rows = allRecords
    .map(recalcRecord)
    .filter(r => r.estado !== 'Pendiente')
    .sort((a, b) => new Date(b.horaInicio) - new Date(a.horaInicio))
    .slice(0, 20);

  if (!rows.length) {
    tbody.innerHTML = '<tr><td colspan="8" class="empty-state">No hay registros activos en proceso.</td></tr>';
    return;
  }

  tbody.innerHTML = rows.map(r => {
    const pct    = Math.min(100, Math.round((r.horasAcondicionadas / 24) * 100));
    const fillCls = getFillClass(r.estado);
    return `
      <tr>
        <td><strong>${esc(r.codigo)}</strong></td>
        <td>${esc(r.tipo)}</td>
        <td>${esc(r.operador)}</td>
        <td class="num">${fmtDatetime(r.horaInicio)}</td>
        <td class="num"><span class="live-counter">${fmtHoras(r.horasAcondicionadas)}</span></td>
        <td class="num">${fmtHoras(r.tiempoRestante)}</td>
        <td>
          <div class="progress-wrap">
            <div class="progress-bar">
              <div class="progress-fill ${fillCls}" style="width:${pct}%"></div>
            </div>
            <span class="progress-pct">${pct}%</span>
          </div>
        </td>
        <td>${badgeHTML(r.estado)}</td>
      </tr>`;
  }).join('');
}

/* ═══════════════════════════════════════════════════════════════════
   8. RENDER — TABLA PRINCIPAL
═══════════════════════════════════════════════════════════════════ */

function renderMainTable(records) {
  const data  = records ?? allRecords.map(recalcRecord);
  filteredRecords = data;

  const tbody = document.getElementById('mainTableBody');
  document.getElementById('recordCount').textContent =
    `${data.length} registro${data.length !== 1 ? 's' : ''}`;

  if (!data.length) {
    tbody.innerHTML = '<tr><td colspan="15" class="empty-state">Sin registros que mostrar.</td></tr>';
    return;
  }

  const sorted = [...data].sort((a, b) => new Date(b.horaInicio) - new Date(a.horaInicio));

  tbody.innerHTML = sorted.map(r => {
    const pct    = Math.min(100, Math.round((r.horasAcondicionadas / 24) * 100));
    const fillCls = getFillClass(r.estado);
    return `
      <tr>
        <td>${esc(r.fecha)}</td>
        <td><strong>${esc(r.codigo)}</strong></td>
        <td>${esc(r.tipo)}</td>
        <td class="num">${fmtNum(r.cantidadInicial)} kg</td>
        <td>${esc(r.turno.split(' ')[0])}</td>
        <td class="num">${fmtDatetime(r.horaInicio)}</td>
        <td class="num">${r.horaFin ? fmtDatetime(r.horaFin) : '<span style="color:var(--text-muted)">—</span>'}</td>
        <td>${esc(r.operador)}</td>
        <td class="num"><span class="live-counter">${fmtHoras(r.horasAcondicionadas)}</span></td>
        <td class="num">${fmtHoras(r.tiempoRestante)}</td>
        <td class="num">${fmtNum(r.consumo)} kg</td>
        <td class="num">${fmtNum(r.stockActual)} kg</td>
        <td class="num" style="color:${r.diferencia < 0 ? 'var(--danger)' : 'var(--success)'}">${fmtNum(r.diferencia)} kg</td>
        <td>${badgeHTML(r.estado)}</td>
        <td>
          <div style="display:flex;gap:5px">
            <button class="btn-icon edit" title="Editar" onclick="editRecord('${r.id}')">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
            </button>
            <button class="btn-icon del" title="Eliminar" onclick="deleteRecord('${r.id}')">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/></svg>
            </button>
          </div>
        </td>
      </tr>`;
  }).join('');
}

/* ═══════════════════════════════════════════════════════════════════
   9. KPIs
═══════════════════════════════════════════════════════════════════ */

function updateKPIs() {
  const live = allRecords.map(recalcRecord);
  document.getElementById('kpiTotal').textContent   = live.length;
  document.getElementById('kpiProcess').textContent = live.filter(r => r.estado === 'En acondicionamiento').length;
  document.getElementById('kpiReady').textContent   = live.filter(r => r.estado === 'Listo para molienda').length;
  document.getElementById('kpiExpired').textContent = live.filter(r => r.estado === 'Vencido').length;
  const totalStock = live.reduce((s, r) => s + (r.stockActual || 0), 0);
  document.getElementById('kpiStock').textContent   = `${fmtNum(totalStock)} kg`;
}

/* ═══════════════════════════════════════════════════════════════════
   10. ALERTAS VISUALES
═══════════════════════════════════════════════════════════════════ */

function checkAlerts() {
  const live    = allRecords.map(recalcRecord);
  const expired = live.filter(r => r.estado === 'Vencido');
  const ready   = live.filter(r => r.estado === 'Listo para molienda');
  const banner  = document.getElementById('alertBanner');

  const msgs = [];
  if (expired.length)
    msgs.push(`⚠ ${expired.length} lote(s) VENCIDO(S): ${expired.map(r => r.codigo).join(', ')}`);
  if (ready.length)
    msgs.push(`✓ ${ready.length} lote(s) LISTO(S) PARA MOLIENDA: ${ready.map(r => r.codigo).join(', ')}`);

  if (msgs.length) {
    banner.innerHTML = msgs.join(' &nbsp;|&nbsp; ');
    banner.style.display = 'block';
  } else {
    banner.style.display = 'none';
  }
}

/* ═══════════════════════════════════════════════════════════════════
   11. FILTROS
═══════════════════════════════════════════════════════════════════ */

function applyFilters() {
  const desde  = document.getElementById('filtFechaDesde').value;
  const hasta  = document.getElementById('filtFechaHasta').value;
  const codigo = document.getElementById('filtCodigo').value.toLowerCase();
  const turno  = document.getElementById('filtTurno').value;
  const estado = document.getElementById('filtEstado').value;

  const live = allRecords.map(recalcRecord);
  const filtered = live.filter(r => {
    if (desde  && r.fecha < desde) return false;
    if (hasta  && r.fecha > hasta) return false;
    if (codigo && !r.codigo.toLowerCase().includes(codigo)) return false;
    if (turno  && r.turno !== turno) return false;
    if (estado && r.estado !== estado) return false;
    return true;
  });

  renderMainTable(filtered);
}

function clearFilters() {
  ['filtFechaDesde','filtFechaHasta','filtCodigo','filtTurno','filtEstado']
    .forEach(id => { document.getElementById(id).value = ''; });
  renderMainTable();
}

/* ═══════════════════════════════════════════════════════════════════
   12. EXPORTACIÓN EXCEL
═══════════════════════════════════════════════════════════════════ */

function exportExcel() {
  if (!filteredRecords.length && !allRecords.length) {
    toast('No hay datos para exportar', 'warning');
    return;
  }

  const data = (filteredRecords.length ? filteredRecords : allRecords.map(recalcRecord));

  const rows = data.map(r => ({
    'Fecha':            r.fecha,
    'Código':           r.codigo,
    'Tipo':             r.tipo,
    'Cant. Inicial (kg)': r.cantidadInicial,
    'Turno':            r.turno,
    'Hora Inicio':      r.horaInicio,
    'Hora Fin':         r.horaFin || '',
    'Operador':         r.operador,
    'Hrs Acond.':       parseFloat(r.horasAcondicionadas.toFixed(2)),
    'T. Restante (h)':  parseFloat(r.tiempoRestante.toFixed(2)),
    'Consumo (kg)':     r.consumo || 0,
    'Stock Actual (kg)':r.stockActual,
    'Diferencia (kg)':  r.diferencia,
    'Estado':           r.estado,
    'Observaciones':    r.observaciones || ''
  }));

  const ws = XLSX.utils.json_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Acondicionamiento');

  const filename = `TriticulumHMI_${new Date().toISOString().slice(0,10)}.xlsx`;
  XLSX.writeFile(wb, filename);
  toast('Archivo Excel exportado', 'success');
}

/* ═══════════════════════════════════════════════════════════════════
   13. FORMULARIO — LISTENERS Y HELPERS
═══════════════════════════════════════════════════════════════════ */

function initFormListeners() {
  const fields = ['fHoraInicio','fHoraFin','fCantidad','fConsumo'];
  fields.forEach(id => {
    const el = document.getElementById(id);
    if (el) el.addEventListener('input', updateCalcPreview);
  });
}

function setDefaultDate() {
  const today = new Date().toISOString().slice(0, 10);
  document.getElementById('fFecha').value = today;

  // Default horaInicio = ahora
  const now = new Date();
  const pad  = n => String(n).padStart(2, '0');
  const local = `${now.getFullYear()}-${pad(now.getMonth()+1)}-${pad(now.getDate())}T${pad(now.getHours())}:${pad(now.getMinutes())}`;
  document.getElementById('fHoraInicio').value = local;
}

function updateCalcPreview() {
  const horaInicio = document.getElementById('fHoraInicio').value;
  const horaFin    = document.getElementById('fHoraFin').value;
  const cantidad   = parseFloat(document.getElementById('fCantidad').value) || 0;
  const consumo    = parseFloat(document.getElementById('fConsumo').value)  || 0;

  if (!horaInicio) return;

  const horas     = calcHorasAcondicionadas(horaInicio, horaFin);
  const restante  = Math.max(0, 24 - horas);
  const stock     = cantidad - consumo;
  const diferencia= stock - cantidad;
  const estado    = calcEstado(horas, horaInicio);

  document.getElementById('calcHoras').textContent    = fmtHoras(horas);
  document.getElementById('calcRestante').textContent = fmtHoras(restante);
  document.getElementById('calcStock').textContent    = `${fmtNum(stock)} kg`;
  document.getElementById('calcDif').textContent      = `${fmtNum(diferencia)} kg`;

  const el = document.getElementById('calcEstado');
  el.innerHTML = badgeHTML(estado);
}

function resetForm() {
  ['fFecha','fCodigo','fTipo','fCantidad','fTurno','fHoraInicio','fHoraFin',
   'fOperador','fConsumo','fObs'].forEach(id => {
    document.getElementById(id).value = '';
    document.getElementById(id).classList.remove('error');
  });
  document.getElementById('editingId').value = '';
  document.getElementById('formTitle').textContent     = 'NUEVO REGISTRO DE ACONDICIONAMIENTO';
  document.getElementById('submitBtnText').textContent = 'Guardar Registro';
  setDefaultDate();
  // Limpiar preview
  ['calcHoras','calcRestante','calcStock','calcDif','calcEstado'].forEach(id => {
    document.getElementById(id).textContent = '--';
  });
}

function setSubmitLoading(loading) {
  const btn  = document.getElementById('submitBtn');
  const span = document.getElementById('submitBtnText');
  if (loading) {
    btn.disabled = true;
    span.innerHTML = '<span class="spinner"></span> Guardando...';
  } else {
    btn.disabled = false;
    span.textContent = document.getElementById('editingId').value ? 'Actualizar Registro' : 'Guardar Registro';
  }
}

/* ═══════════════════════════════════════════════════════════════════
   14. SECCIONES — NAVEGACIÓN
═══════════════════════════════════════════════════════════════════ */

const SECTION_TITLES = {
  dashboard: 'DASHBOARD PRINCIPAL',
  registro:  'NUEVO REGISTRO',
  tabla:     'HISTORIAL DE REGISTROS',
  config:    'CONFIGURACIÓN DEL SISTEMA'
};

function showSection(name) {
  document.querySelectorAll('.section').forEach(s => s.classList.remove('active'));
  document.querySelectorAll('.nav-item').forEach(n => n.classList.remove('active'));

  document.getElementById(`section-${name}`)?.classList.add('active');
  document.querySelector(`[data-section="${name}"]`)?.classList.add('active');
  document.getElementById('sectionTitle').textContent = SECTION_TITLES[name] || '';

  // Si vamos a tabla, refrescar filtros
  if (name === 'tabla') {
    renderMainTable();
  }
  // Cerrar sidebar en móvil
  if (window.innerWidth < 900) {
    document.getElementById('sidebar').classList.remove('open');
  }
}

function toggleSidebar() {
  document.getElementById('sidebar').classList.toggle('open');
}

/* ═══════════════════════════════════════════════════════════════════
   15. MODAL CONFIRMACIÓN
═══════════════════════════════════════════════════════════════════ */

function showModal(title, msg, onConfirm) {
  document.getElementById('modalTitle').textContent = title;
  document.getElementById('modalMsg').innerHTML     = msg;
  pendingModalAction = onConfirm;
  document.getElementById('modalOverlay').classList.add('open');
  document.getElementById('modalConfirmBtn').onclick = () => {
    closeModal();
    onConfirm();
  };
}

function closeModal() {
  document.getElementById('modalOverlay').classList.remove('open');
  pendingModalAction = null;
}

// Cierra modal al hacer click fuera
document.addEventListener('DOMContentLoaded', () => {
  document.getElementById('modalOverlay').addEventListener('click', e => {
    if (e.target === document.getElementById('modalOverlay')) closeModal();
  });
});

/* ═══════════════════════════════════════════════════════════════════
   16. TOAST NOTIFICATIONS
═══════════════════════════════════════════════════════════════════ */

function toast(msg, type = 'info', duration = 3500) {
  const icons = {
    success: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="20 6 9 17 4 12"/></svg>',
    error:   '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/></svg>',
    warning: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>',
    info:    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg>'
  };
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.innerHTML = `<span class="toast-icon">${icons[type] || icons.info}</span><span>${msg}</span>`;
  document.getElementById('toastContainer').appendChild(el);
  setTimeout(() => el.remove(), duration);
}

/* ═══════════════════════════════════════════════════════════════════
   17. AUTO-SYNC CADA 60 SEGUNDOS
═══════════════════════════════════════════════════════════════════ */

function startAutoSync() {
  if (syncInterval) clearInterval(syncInterval);
  syncInterval = setInterval(() => {
    loadData();
  }, 60000);
}

/* ═══════════════════════════════════════════════════════════════════
   18. ESTADO DB / UI HELPERS
═══════════════════════════════════════════════════════════════════ */

function setDbStatus(state, label) {
  const dot  = document.getElementById('dbStatusDot');
  const text = document.getElementById('dbStatusText');
  dot.className  = `status-dot ${state}`;
  text.textContent = label;
}

function updateSyncTime() {
  const now = new Date();
  const t   = now.toLocaleTimeString('es-PE', { hour12: false });
  document.getElementById('lastSync').textContent = t;
}

function updateInfoPanel() {
  document.getElementById('infoTotal').textContent = allRecords.length;
  document.getElementById('infoSync').textContent  =
    new Date().toLocaleTimeString('es-PE', { hour12: false });
}

/* ═══════════════════════════════════════════════════════════════════
   19. UTILIDADES
═══════════════════════════════════════════════════════════════════ */

function generateId() {
  return 'TRG-' + Date.now() + '-' + Math.random().toString(36).slice(2, 7).toUpperCase();
}

function esc(str) {
  if (str == null) return '';
  return String(str)
    .replace(/&/g,'&amp;')
    .replace(/</g,'&lt;')
    .replace(/>/g,'&gt;')
    .replace(/"/g,'&quot;');
}

function fmtNum(n) {
  if (n == null || isNaN(n)) return '0.00';
  return parseFloat(n).toLocaleString('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function fmtHoras(h) {
  if (h == null || isNaN(h)) return '0h 0m';
  const hrs = Math.floor(h);
  const min = Math.round((h - hrs) * 60);
  return `${hrs}h ${String(min).padStart(2,'0')}m`;
}

function fmtDatetime(dt) {
  if (!dt) return '—';
  try {
    return new Date(dt).toLocaleString('es-PE', {
      day:'2-digit', month:'2-digit', year:'2-digit',
      hour:'2-digit', minute:'2-digit', hour12: false
    });
  } catch { return dt; }
}

function getFillClass(estado) {
  switch (estado) {
    case 'En acondicionamiento':   return 'fill-process';
    case 'Acondicionado +24h':     return 'fill-process';
    case 'Listo para molienda':    return 'fill-ready';
    case 'Vencido':                return 'fill-expired';
    default:                       return 'fill-pending';
  }
}

function badgeHTML(estado) {
  const map = {
    'Pendiente':            'badge-pending',
    'En acondicionamiento': 'badge-process',
    'Acondicionado +24h':   'badge-plus24',
    'Listo para molienda':  'badge-ready',
    'Vencido':              'badge-expired'
  };
  const cls = map[estado] || 'badge-pending';
  return `<span class="badge ${cls}">${esc(estado)}</span>`;
}
