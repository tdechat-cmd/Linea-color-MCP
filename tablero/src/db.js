import pg from "pg";
import { randomUUID } from "node:crypto";

const SUPUESTOS = { roas: 6, envio_moova_caba: 7082, envio_moova_gba: 10224, envio_intralog: 15800, envio_interior: 18000, envio_retiro: 0, comision_pct: 0 };
const PARIDAD = {
  precio_cfr_usd_t: 1300, seguro_pct: 0.5, arancel_pct: 12, tasa_est_pct: 3, gastos_pct: 8, iva_pct: 21, tipo_cambio: 1604, costo_kg_manual: null,
  fuente: "valores al 25/11/2026. PP homopolímero CFR Sudamérica ~USD 1.300–1.350/t (Platts) y ofertas CFR Asia USD 1.210–1.380/t (Polymerupdate, noviembre 2026); dólar mayorista $1.604 (cierre 25/11/2026). Derecho de importación 12% y tasa estadística 3% son valores de referencia: confirmalos con tu despachante para la posición 3902.10.",
};


// Carga inicial de compromisos (préstamos Credicoop al 1/12/2026 y fondeo de caja de diciembre)
const PRESTAMOS = [
  { op: "BC1840627", concepto: "Préstamo aguinaldo", dia: 29, cuotas: { "2026-12": 2022394.09 } },
  { op: "BC-1736377", concepto: "Préstamo capital de trabajo", dia: 22, cuotas: { "2026-12": 1317319.94, "2027-01": 1314842.69 } },
  { op: "BC1814506", concepto: "Préstamo aguinaldo", dia: 25, cuotas: { "2026-12": 935897.82, "2027-01": 923006.56, "2027-02": 922410.33 } },
  { op: "BC1823372", concepto: "Préstamo p/cancelar otro préstamo", dia: 23, cuotas: { "2026-12": 562715.39, "2027-01": 566744.28, "2027-02": 559798.04, "2027-03": 556910.71, "2027-04": 556595.62 } },
  { op: "BC1849303", concepto: "Préstamo por descubierto", dia: 28, cuotas: {
    "2026-12": 1416170.42, "2027-01": 1400696.43, "2027-02": 1433778.51, "2027-03": 1373297.68, "2027-04": 1381182.98, "2027-05": 1388391.18,
    "2027-06": 1404695.8, "2027-07": 1373574.09, "2027-08": 1387490.07, "2027-09": 1397094.74, "2027-10": 1385369.11, "2027-11": 1403336.64,
    "2027-12": 1365932.6, "2028-01": 1380052.91, "2028-02": 1381133.59, "2028-03": 1357950.58, "2028-04": 135879.83, "2028-05": 1364620.96,
    "2028-06": 1351816.04, "2028-07": 1349242.25, "2028-08": 1346958.03 } },
];
const FONDEO_DIC = [
  { concepto: "Moova plan", acreedor: "Moova", categoria: "logistica", monto: 6220546.31, venc: "2026-12-03", prioridad: "media", negociable: true, notas: "Negociable" },
  { concepto: "Moova factura", acreedor: "Moova", categoria: "logistica", monto: 4696920.53, venc: "2026-12-09", prioridad: "media", negociable: false, notas: "" },
  { concepto: "Moova factura", acreedor: "Moova", categoria: "logistica", monto: 5532988.18, venc: "2026-12-18", prioridad: "media", negociable: false, notas: "" },
  { concepto: "Simpa materia prima", acreedor: "Simpa", categoria: "materia_prima", monto: 6300000, venc: "2026-12-10", prioridad: "alta", negociable: false, notas: "Materia prima" },
  { concepto: "Simpa materia prima", acreedor: "Simpa", categoria: "materia_prima", monto: 6300000, venc: "2026-12-17", prioridad: "alta", negociable: false, notas: "Materia prima" },
  { concepto: "Moratoria cuota", acreedor: "Moratoria", categoria: "impuestos", monto: 5500000, venc: null, prioridad: "alta", negociable: false, notas: "Fecha a confirmar" },
  { concepto: "Nakala saldo noviembre", acreedor: "Nakala", categoria: "servicios", monto: 1150000, venc: null, prioridad: "baja", negociable: true, notas: "Fecha a confirmar. Negociable" },
  { concepto: "Fee diciembre", acreedor: "Nakala", categoria: "servicios", monto: 2890378, venc: null, prioridad: "baja", negociable: true, notas: "Fecha a confirmar. Negociable" },
  { concepto: "Corrucart cajas", acreedor: "Corrucart", categoria: "proveedores", monto: 0, venc: null, prioridad: "media", negociable: false, notas: "Cajas, pago parcial con cheque. Falta cargar monto y fecha" },
  { concepto: "Mercado Pago", acreedor: "Mercado Pago", categoria: "financiero", monto: 18383820, venc: null, prioridad: "alta", negociable: false, notas: "Vencimiento. Falta la fecha" },
  { concepto: "Aleph", acreedor: "Aleph", categoria: "proveedores", monto: 7152500, venc: "2026-12-30", prioridad: "media", negociable: false, notas: "" },
  { concepto: "Aleph", acreedor: "Aleph", categoria: "proveedores", monto: 1871379, venc: "2026-12-30", prioridad: "media", negociable: false, notas: "" },
  { concepto: "Aleph", acreedor: "Aleph", categoria: "proveedores", monto: 187137, venc: "2026-12-30", prioridad: "media", negociable: false, notas: "" },
];
const CAJA = { saldo_inicial: 0, fecha_saldo: null, dias_acreditacion: 14, comision_pct: 6, factor_venta: 1, colchon: 3000000 };

export function createDb(connectionString) {
  const ssl = /localhost|127\.0\.0\.1|\.railway\.internal/.test(connectionString) ? false : { rejectUnauthorized: false };
  const pool = new pg.Pool({ connectionString, ssl, max: 5 });
  const q = (text, params) => pool.query(text, params);

  async function init() {
    const pendientes = [];
    await q(`CREATE TABLE IF NOT EXISTS usuarios (
      id SERIAL PRIMARY KEY,
      email TEXT UNIQUE NOT NULL,
      nombre TEXT NOT NULL DEFAULT '',
      password_hash TEXT NOT NULL,
      rol TEXT NOT NULL CHECK (rol IN ('admin','editor','lector')),
      creado TIMESTAMPTZ NOT NULL DEFAULT now()
    )`);
    await q(`CREATE TABLE IF NOT EXISTS config (key TEXT PRIMARY KEY, value JSONB NOT NULL)`);
    await q(`CREATE TABLE IF NOT EXISTS insumos (
      id TEXT PRIMARY KEY, nombre TEXT NOT NULL, tipo TEXT NOT NULL, unidad TEXT NOT NULL DEFAULT 'u.', costo_unit NUMERIC
    )`);
    await q(`CREATE TABLE IF NOT EXISTS consumos (
      id TEXT PRIMARY KEY, variant_id TEXT NOT NULL, articulo TEXT NOT NULL DEFAULT '', insumo_id TEXT NOT NULL, cantidad NUMERIC NOT NULL
    )`);
    await q(`CREATE TABLE IF NOT EXISTS compromisos (
      id TEXT PRIMARY KEY,
      concepto TEXT NOT NULL,
      acreedor TEXT NOT NULL DEFAULT '',
      categoria TEXT NOT NULL DEFAULT 'otro',
      monto NUMERIC NOT NULL DEFAULT 0,
      pagado NUMERIC NOT NULL DEFAULT 0,
      vencimiento DATE,
      vencimiento_original DATE,
      fecha_compromiso DATE,
      prioridad TEXT NOT NULL DEFAULT 'media',
      negociable BOOLEAN NOT NULL DEFAULT false,
      estado TEXT NOT NULL DEFAULT 'pendiente',
      medio TEXT NOT NULL DEFAULT '',
      notas TEXT NOT NULL DEFAULT '',
      origen TEXT NOT NULL DEFAULT 'manual',
      referencia TEXT NOT NULL DEFAULT '',
      padre_id TEXT,
      creado TIMESTAMPTZ NOT NULL DEFAULT now(),
      actualizado TIMESTAMPTZ NOT NULL DEFAULT now()
    )`);
    await q(`CREATE TABLE IF NOT EXISTS compromiso_eventos (
      id SERIAL PRIMARY KEY, compromiso_id TEXT NOT NULL, fecha TIMESTAMPTZ NOT NULL DEFAULT now(),
      accion TEXT NOT NULL, detalle JSONB NOT NULL DEFAULT '{}'::jsonb, usuario TEXT NOT NULL DEFAULT ''
    )`);
    await q(`CREATE TABLE IF NOT EXISTS ingresos (
      id TEXT PRIMARY KEY, concepto TEXT NOT NULL, tipo TEXT NOT NULL DEFAULT 'otro', fecha DATE NOT NULL, monto NUMERIC NOT NULL, notas TEXT NOT NULL DEFAULT ''
    )`);
    await q(`INSERT INTO config (key, value) VALUES ('supuestos', $1), ('paridad', $2), ('caja', $3) ON CONFLICT (key) DO NOTHING`, [SUPUESTOS, PARIDAD, CAJA]);
    const n = Number((await q("SELECT count(*)::int AS n FROM compromisos")).rows[0].n);
    const seeded = await q("SELECT 1 FROM config WHERE key = 'cashflow_seed'");
    if (n === 0 && !seeded.rows.length) {
      for (const p of PRESTAMOS) {
        const meses = Object.entries(p.cuotas);
        meses.forEach(([mes, monto], i) => {
          const venc = `${mes}-${String(p.dia).padStart(2, "0")}`;
          pendientes.push([`${p.concepto} ${p.op} · cuota ${i + 2}/${meses.length + 1}`, "Credicoop", "prestamo", monto, venc, "alta", false, "Cuota con intereses e impuestos", "prestamos", p.op]);
        });
      }
      for (const f of FONDEO_DIC) pendientes.push([f.concepto, f.acreedor, f.categoria, f.monto, f.venc, f.prioridad, f.negociable, f.notas, "planilla", ""]);
      for (const r of pendientes) {
        await q(`INSERT INTO compromisos (id, concepto, acreedor, categoria, monto, vencimiento, vencimiento_original, prioridad, negociable, notas, origen, referencia)
          VALUES ($1,$2,$3,$4,$5,$6,$6,$7,$8,$9,$10,$11)`, [randomUUID(), ...r]);
      }
      await q("INSERT INTO config (key, value) VALUES ('cashflow_seed', $1) ON CONFLICT (key) DO NOTHING", [{ at: new Date().toISOString(), n: pendientes.length }]);
    }
    await q(`INSERT INTO insumos (id, nombre, tipo, unidad, costo_unit) VALUES ('pp', 'Polipropileno (PP)', 'plastico', 'kg', NULL) ON CONFLICT (id) DO NOTHING`);
  }

  const num = (v) => (v === null || v === undefined ? null : Number(v));
  const rowInsumo = (r) => ({ id: r.id, nombre: r.nombre, tipo: r.tipo, unidad: r.unidad, costo_unit: num(r.costo_unit) });
  const rowCompromiso = (r) => ({
    id: r.id, concepto: r.concepto, acreedor: r.acreedor, categoria: r.categoria, monto: Number(r.monto), pagado: Number(r.pagado),
    saldo: Math.round((Number(r.monto) - Number(r.pagado)) * 100) / 100, vencimiento: r.venc || null, vencimiento_original: r.venc_orig || null,
    fecha_compromiso: r.f_comp || null, prioridad: r.prioridad, negociable: r.negociable, estado: r.estado, medio: r.medio, notas: r.notas,
    origen: r.origen, referencia: r.referencia, padre_id: r.padre_id,
  });
  const rowConsumo = (r) => ({ id: r.id, variant_id: r.variant_id, articulo: r.articulo, insumo_id: r.insumo_id, cantidad: num(r.cantidad) });

  return {
    pool, init,
    // usuarios
    countUsers: async () => Number((await q("SELECT count(*)::int AS n FROM usuarios")).rows[0].n),
    userByEmail: async (email) => (await q("SELECT * FROM usuarios WHERE lower(email) = lower($1)", [email])).rows[0],
    userById: async (id) => (await q("SELECT id, email, nombre, rol, password_hash FROM usuarios WHERE id = $1", [id])).rows[0],
    listUsers: async () => (await q("SELECT id, email, nombre, rol, creado FROM usuarios ORDER BY email")).rows,
    createUser: async ({ email, nombre, password_hash, rol }) =>
      (await q("INSERT INTO usuarios (email, nombre, password_hash, rol) VALUES ($1,$2,$3,$4) RETURNING id, email, nombre, rol", [email.toLowerCase(), nombre || "", password_hash, rol])).rows[0],
    updateUser: async (id, { rol, password_hash, nombre }) => {
      if (rol) await q("UPDATE usuarios SET rol = $2 WHERE id = $1", [id, rol]);
      if (password_hash) await q("UPDATE usuarios SET password_hash = $2 WHERE id = $1", [id, password_hash]);
      if (nombre !== undefined) await q("UPDATE usuarios SET nombre = $2 WHERE id = $1", [id, nombre]);
    },
    deleteUser: async (id) => q("DELETE FROM usuarios WHERE id = $1", [id]),
    countAdmins: async () => Number((await q("SELECT count(*)::int AS n FROM usuarios WHERE rol = 'admin'")).rows[0].n),
    // config
    getConfig: async (key) => (await q("SELECT value FROM config WHERE key = $1", [key])).rows[0]?.value || null,
    setConfig: async (key, value) => q("INSERT INTO config (key, value) VALUES ($1,$2) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value", [key, value]),
    // insumos
    listInsumos: async () => (await q("SELECT * FROM insumos ORDER BY nombre")).rows.map(rowInsumo),
    putInsumo: async (id, i) => rowInsumo((await q(
      `INSERT INTO insumos (id, nombre, tipo, unidad, costo_unit) VALUES ($1,$2,$3,$4,$5)
       ON CONFLICT (id) DO UPDATE SET nombre = EXCLUDED.nombre, tipo = EXCLUDED.tipo, unidad = EXCLUDED.unidad, costo_unit = EXCLUDED.costo_unit RETURNING *`,
      [id || randomUUID(), i.nombre, i.tipo, i.unidad, i.costo_unit])).rows[0]),
    deleteInsumo: async (id) => {
      const used = (await q("SELECT 1 FROM consumos WHERE insumo_id = $1 LIMIT 1", [id])).rows.length;
      if (used) { const e = new Error("El insumo está en uso"); e.status = 409; throw e; }
      await q("DELETE FROM insumos WHERE id = $1", [id]);
    },
    // consumos
    listConsumos: async () => (await q("SELECT * FROM consumos ORDER BY articulo, id")).rows.map(rowConsumo),
    putConsumo: async (id, c) => rowConsumo((await q(
      `INSERT INTO consumos (id, variant_id, articulo, insumo_id, cantidad) VALUES ($1,$2,$3,$4,$5)
       ON CONFLICT (id) DO UPDATE SET variant_id = EXCLUDED.variant_id, articulo = EXCLUDED.articulo, insumo_id = EXCLUDED.insumo_id, cantidad = EXCLUDED.cantidad RETURNING *`,
      [id || randomUUID(), c.variant_id, c.articulo || "", c.insumo_id, c.cantidad])).rows[0]),
    deleteConsumo: async (id) => q("DELETE FROM consumos WHERE id = $1", [id]),
    // cashflow
    q,
    pool,
    listCompromisos: async () => (await q(`SELECT c.*, to_char(c.vencimiento,'YYYY-MM-DD') AS venc, to_char(c.vencimiento_original,'YYYY-MM-DD') AS venc_orig,
        to_char(c.fecha_compromiso,'YYYY-MM-DD') AS f_comp FROM compromisos c ORDER BY c.vencimiento NULLS LAST, c.concepto`)).rows.map(rowCompromiso),
    getCompromiso: async (id) => { const r = (await q(`SELECT c.*, to_char(c.vencimiento,'YYYY-MM-DD') AS venc, to_char(c.vencimiento_original,'YYYY-MM-DD') AS venc_orig,
        to_char(c.fecha_compromiso,'YYYY-MM-DD') AS f_comp FROM compromisos c WHERE id = $1`, [id])).rows[0]; return r ? rowCompromiso(r) : null; },
    listEventos: async () => (await q("SELECT id, compromiso_id, fecha, accion, detalle, usuario FROM compromiso_eventos ORDER BY fecha DESC LIMIT 2000")).rows,
    listIngresos: async () => (await q("SELECT id, concepto, tipo, to_char(fecha,'YYYY-MM-DD') AS fecha, monto, notas FROM ingresos ORDER BY fecha")).rows.map((r) => ({ ...r, monto: Number(r.monto) })),
    putIngreso: async (id, i) => (await q(`INSERT INTO ingresos (id, concepto, tipo, fecha, monto, notas) VALUES ($1,$2,$3,$4,$5,$6)
      ON CONFLICT (id) DO UPDATE SET concepto = EXCLUDED.concepto, tipo = EXCLUDED.tipo, fecha = EXCLUDED.fecha, monto = EXCLUDED.monto, notas = EXCLUDED.notas RETURNING id`,
      [id || randomUUID(), i.concepto, i.tipo, i.fecha, i.monto, i.notas || ""])).rows[0],
    deleteIngreso: async (id) => q("DELETE FROM ingresos WHERE id = $1", [id]),
  };
}
