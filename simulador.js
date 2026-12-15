// Salva-Vias · Prototipo del puesto de mando (hito H2)
// Simulación de una línea circular dividida en cantones, con protección automática (ATP),
// modo degradado, detección de rotura de carril y caja negra de eventos.

// ---------- Parámetros de la línea ----------
const NUM_CANTONES = 12;          // cantones de 1 km
const LONG_CANTON = 1000;         // metros
const LONG_LINEA = NUM_CANTONES * LONG_CANTON;
const V_LINEA_NORMAL = 160 / 3.6; // m/s
const V_LINEA_DEGRADADO = 40 / 3.6;
const ACELERACION = 0.8;          // m/s²
const FRENO_SERVICIO = 0.6;       // m/s²
const FRENO_EMERGENCIA = 1.5;     // m/s²
const MARGEN_PARADA = 50;         // metros antes del fin de autoridad
const LONG_TREN = 200;
const RETARDO_DETECCION = 1.5;    // segundos hasta detectar una rotura
const ESTACIONES = [{ nombre: "Estación Norte", canton: 2 }, { nombre: "Estación Sur", canton: 8 }];

const ESCENARIOS = {
  normal: {
    desc: "Tres trenes circulan en modo normal. La protección automática mantiene la separación entre ellos: cada tren solo puede avanzar hasta el inicio del siguiente cantón ocupado.",
    eventos: []
  },
  rotura: {
    desc: "A partir de los 40 s se produce una rotura de carril delante del tren T-101. El sistema la detecta, bloquea el cantón, avisa al puesto de mando y el ATP aplica el frenado de emergencia.",
    eventos: [{ t: 40, accion: "rotura" }]
  },
  degradado: {
    desc: "A los 30 s falla la comunicación con los equipos de vía. El sistema pasa a modo degradado más restrictivo: 40 km/h y autorización de un solo cantón.",
    eventos: [{ t: 30, accion: "degradado" }]
  },
  sinatp: {
    desc: "La misma rotura de carril, a partir de los 40 s, pero con la protección automática desactivada. Sirve para comparar: sin ATP la rotura no se detecta y el tren entra en el cantón afectado.",
    eventos: [{ t: 0, accion: "sinatp" }, { t: 40, accion: "rotura" }]
  }
};

// ---------- Estado ----------
let estado;
let enMarcha = false;
let factorVel = 1;
let trenSeleccionado = "T-101";
let ultimoInstante = null;

function estadoInicial(escenario) {
  return {
    t: 0,
    escenario,
    eventosPendientes: ESCENARIOS[escenario].eventos.map(e => ({ ...e })),
    modoDegradado: false,
    atpActivo: true,
    cantones: Array.from({ length: NUM_CANTONES }, (_, i) => ({ id: i, roto: false, detectado: false, tRotura: 0 })),
    trenes: [
      crearTren("T-101", 1500, "#38bdf8"),
      crearTren("T-202", 5500, "#a78bfa"),
      crearTren("T-303", 9500, "#facc15")
    ],
    alarmas: [],
    registro: [],
    resumen: { emergencias: 0, intervenciones: 0, incidentes: 0 }
  };
}

function crearTren(id, s, color) {
  return { id, s, v: 0, color, freno: "ninguno", detenido: false, incidente: false, vPermitida: 0, autoridad: 0, autoridadParada: 0, enIntervencion: false };
}

// ---------- Utilidades ----------
const mod = (x, m) => ((x % m) + m) % m;
const cantonDe = s => Math.floor(mod(s, LONG_LINEA) / LONG_CANTON);
const distanciaAdelante = (desde, hasta) => mod(hasta - desde, LONG_LINEA);
const kmh = v => Math.round(v * 3.6);
const reloj = t => {
  const m = Math.floor(t / 60), s = Math.floor(t % 60);
  return `T+${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
};

function cantonesOcupados(tren) {
  const lista = new Set();
  for (let d = 0; d <= LONG_TREN; d += 50) lista.add(cantonDe(tren.s - d));
  return lista;
}

function ocupacion() {
  const ocup = Array.from({ length: NUM_CANTONES }, () => []);
  for (const tren of estado.trenes) {
    for (const c of cantonesOcupados(tren)) ocup[c].push(tren.id);
  }
  return ocup;
}

// ---------- Registro y alarmas ----------
function registrar(tren, canton, evento, detalle, nivel = "info") {
  estado.registro.unshift({ t: reloj(estado.t), tren, canton: canton === null ? "-" : `C${canton + 1}`, evento, detalle, nivel });
  pintarRegistro();
}

function alarma(texto, nivel = "critico") {
  estado.alarmas.unshift({ texto: `${reloj(estado.t)} · ${texto}`, nivel, nueva: true });
  pintarAlarmas();
}

// ---------- Acciones del instructor ----------
// Distancia mínima para que el tren pueda pararse con el freno de emergencia (con margen)
function distanciaSegura(tren) {
  return (tren.v * tren.v) / (2 * FRENO_EMERGENCIA) + tren.v * RETARDO_DETECCION + 120;
}

// En el ejercicio, la rotura se provoca cuando el tren va rápido y cerca del siguiente cantón
function roturaOportuna() {
  const tren = estado.trenes.find(t => t.id === "T-101");
  const d = distanciaAdelante(tren.s, mod(cantonDe(tren.s) + 1, NUM_CANTONES) * LONG_CANTON);
  return tren.v > 25 && d > distanciaSegura(tren) && d < distanciaSegura(tren) + 150;
}

function provocarRotura(idTren = trenSeleccionado) {
  const tren = estado.trenes.find(t => t.id === idTren) || estado.trenes[0];
  let c = mod(cantonDe(tren.s) + 1, NUM_CANTONES);
  if (distanciaAdelante(tren.s, c * LONG_CANTON) < distanciaSegura(tren)) c = mod(c + 1, NUM_CANTONES);
  romperCanton(c);
}

function romperCanton(c) {
  const canton = estado.cantones[c];
  if (canton.roto) return;
  canton.roto = true;
  canton.detectado = false;
  canton.tRotura = estado.t;
  registrar("-", c, "Rotura de carril", "Se produce una rotura en el cantón", "aviso");
}

function repararTodo() {
  estado.cantones.forEach(c => { c.roto = false; c.detectado = false; });
  estado.trenes.forEach(t => { if (!t.incidente) { t.detenido = false; t.freno = "ninguno"; } });
  registrar("-", null, "Vía reparada", "El instructor da por reparadas todas las vías");
}

function cambiarDegradado(activar) {
  estado.modoDegradado = activar;
  if (activar) {
    registrar("-", null, "Modo degradado", "Fallo de comunicación con los equipos de vía: 40 km/h y autorización de un cantón", "aviso");
    alarma("Paso a modo degradado", "aviso");
  } else {
    registrar("-", null, "Modo normal", "Se recupera la comunicación con los equipos de vía");
  }
  actualizarBotones();
}

function cambiarATP(activar) {
  estado.atpActivo = activar;
  registrar("-", null, activar ? "ATP activado" : "ATP desactivado",
    activar ? "Protección automática en servicio" : "Comparativa de formación sin protección automática", activar ? "info" : "aviso");
  actualizarBotones();
}

// ---------- Simulación ----------
function paso(dt) {
  estado.t += dt;

  // Eventos programados del ejercicio
  for (const ev of estado.eventosPendientes) {
    if (!ev.hecho && estado.t >= ev.t) {
      ev.hecho = true;
      if (ev.accion === "rotura") {
        if (!roturaOportuna() && estado.t < ev.t + 40) { ev.hecho = false; continue; }
        provocarRotura("T-101");
      }
      if (ev.accion === "degradado") cambiarDegradado(true);
      if (ev.accion === "sinatp") cambiarATP(false);
    }
  }

  // Detección de roturas (solo con el sistema de protección activo)
  estado.cantones.forEach(c => {
    if (c.roto && !c.detectado && estado.atpActivo && estado.t - c.tRotura >= RETARDO_DETECCION) {
      c.detectado = true;
      registrar("-", c.id, "Rotura detectada", "Cantón bloqueado y aviso al puesto de mando", "critico");
      alarma(`Rotura de carril detectada en C${c.id + 1}`);
    }
  });

  const ocup = ocupacion();

  for (const tren of estado.trenes) {
    if (tren.incidente) { tren.v = 0; continue; }

    // Autorización de movimiento: hasta el inicio del primer cantón ocupado o bloqueado
    const cActual = cantonDe(tren.s);
    const maxCantones = estado.modoDegradado ? 1 : 5;
    let autoridad = distanciaAdelante(tren.s, mod(cActual + 1, NUM_CANTONES) * LONG_CANTON);
    for (let k = 1; k <= maxCantones; k++) {
      const c = mod(cActual + k, NUM_CANTONES);
      const otro = ocup[c].some(id => id !== tren.id);
      const bloqueado = estado.cantones[c].roto && estado.cantones[c].detectado;
      if (otro || bloqueado) break;
      autoridad += LONG_CANTON;
    }
    if (estado.cantones[cActual].roto && estado.cantones[cActual].detectado) autoridad = 0;
    autoridad = Math.max(0, autoridad - MARGEN_PARADA);

    const vLinea = estado.modoDegradado ? V_LINEA_DEGRADADO : V_LINEA_NORMAL;
    const vCurva = Math.sqrt(2 * FRENO_SERVICIO * autoridad);
    tren.autoridad = autoridad;
    tren.vPermitida = Math.min(vLinea, vCurva);

    let a;
    if (estado.atpActivo) {
      // Supervisión ATP
      if (tren.freno !== "emergencia" && tren.v > vCurva + 15 / 3.6) {
        tren.freno = "emergencia";
        estado.resumen.emergencias++;
        registrar(tren.id, cActual, "Frenado de emergencia", `ATP: ${kmh(tren.v)} km/h con ${Math.round(autoridad)} m de autorización`, "critico");
        alarma(`Frenado de emergencia de ${tren.id}`);
      } else if (tren.freno === "ninguno" && tren.v > vLinea + 5 / 3.6 && !tren.enIntervencion) {
        tren.enIntervencion = true;
        estado.resumen.intervenciones++;
        registrar(tren.id, cActual, "Intervención ATP", `Freno de servicio hasta ${kmh(vLinea)} km/h`, "aviso");
      }
      if (tren.freno === "emergencia") {
        a = -FRENO_EMERGENCIA;
        if (tren.v <= 0.01) {
          tren.freno = "parado";
          tren.autoridadParada = autoridad;
          registrar(tren.id, cActual, "Tren detenido", `Parado a ${Math.round(autoridad)} m del cantón bloqueado`);
        }
      } else {
        // Conducción: seguir la velocidad permitida sin superarla
        const objetivo = tren.vPermitida - 2 / 3.6;
        if (tren.v < objetivo - 0.5) a = ACELERACION;
        else if (tren.v > objetivo) a = -FRENO_SERVICIO;
        else a = 0;
        // Tras una emergencia, el tren sigue parado hasta que la vía queda libre
        if (tren.freno === "parado") {
          if (autoridad > tren.autoridadParada + 100) tren.freno = "ninguno";
          else a = -FRENO_SERVICIO;
        }
      }
    } else {
      // Sin ATP: el maquinista solo ve las señales a 300 m y la rotura no se detecta
      const proxSenal = mod(cActual + 1, NUM_CANTONES);
      const dSenal = distanciaAdelante(tren.s, proxSenal * LONG_CANTON);
      const rojo = ocup[proxSenal].some(id => id !== tren.id);
      if (rojo && dSenal < 300) a = -FRENO_SERVICIO;
      else if (tren.v < vLinea - 0.5) a = ACELERACION;
      else if (tren.v > vLinea) a = -FRENO_SERVICIO;
      else a = 0;
    }

    tren.v = Math.max(0, tren.v + a * dt);
    if (tren.v <= vLinea) tren.enIntervencion = false;
    const antes = cantonDe(tren.s);
    tren.s = mod(tren.s + tren.v * dt, LONG_LINEA);
    const despues = cantonDe(tren.s);
    if (antes !== despues) registrar(tren.id, despues, "Entrada en cantón", `${kmh(tren.v)} km/h`);

    // Incidente: entrada en un cantón con carril roto
    if (estado.cantones[despues].roto && tren.v > 0.5) {
      tren.incidente = true;
      tren.v = 0;
      estado.resumen.incidentes++;
      registrar(tren.id, despues, "INCIDENTE GRAVE", "El tren entra en un cantón con carril roto", "critico");
      alarma(`Incidente grave: ${tren.id} entra en C${despues + 1} con carril roto`);
    }
  }
}

// ---------- Dibujo de la línea ----------
const lienzo = document.getElementById("lienzo");
const ctx = lienzo.getContext("2d");
const GEO = { cx: 480, cy: 230, recta: 520, radio: 150 };
const PERIMETRO = 2 * GEO.recta + 2 * Math.PI * GEO.radio;

// Convierte una posición en metros en un punto del óvalo
function punto(s) {
  let d = mod(s, LONG_LINEA) / LONG_LINEA * PERIMETRO;
  const { cx, cy, recta, radio } = GEO;
  const arco = Math.PI * radio;
  if (d < recta) return { x: cx - recta / 2 + d, y: cy - radio, ang: 0 };
  d -= recta;
  if (d < arco) {
    const a = -Math.PI / 2 + d / radio;
    return { x: cx + recta / 2 + radio * Math.cos(a), y: cy + radio * Math.sin(a), ang: a + Math.PI / 2 };
  }
  d -= arco;
  if (d < recta) return { x: cx + recta / 2 - d, y: cy + radio, ang: Math.PI };
  d -= recta;
  const a = Math.PI / 2 + d / radio;
  return { x: cx - recta / 2 + radio * Math.cos(a), y: cy + radio * Math.sin(a), ang: a + Math.PI / 2 };
}

function trazo(desde, hasta, color, ancho) {
  ctx.strokeStyle = color;
  ctx.lineWidth = ancho;
  ctx.lineCap = "round";
  ctx.beginPath();
  const pasos = Math.max(2, Math.ceil((hasta - desde) / 40));
  for (let i = 0; i <= pasos; i++) {
    const p = punto(desde + (hasta - desde) * i / pasos);
    if (i === 0) ctx.moveTo(p.x, p.y); else ctx.lineTo(p.x, p.y);
  }
  ctx.stroke();
}

function colorSenal(c, ocup) {
  const ocupado = ocup[c].length > 0 || (estado.cantones[c].roto && estado.cantones[c].detectado);
  if (ocupado) return "#ef4444";
  const sig = mod(c + 1, NUM_CANTONES);
  if (ocup[sig].length > 0 || (estado.cantones[sig].roto && estado.cantones[sig].detectado)) return "#fbbf24";
  return "#4ade80";
}

function dibujarLinea() {
  const ocup = ocupacion();
  const parpadeo = Math.floor(performance.now() / 400) % 2 === 0;
  ctx.clearRect(0, 0, lienzo.width, lienzo.height);

  // Cantones
  for (let c = 0; c < NUM_CANTONES; c++) {
    const ini = c * LONG_CANTON + 15, fin = (c + 1) * LONG_CANTON - 15;
    let color = "#3b4c72";
    if (ocup[c].length > 0) color = "#ef4444";
    if (estado.cantones[c].roto && (estado.cantones[c].detectado || !estado.atpActivo)) color = parpadeo ? "#e83e8c" : "#7a1d4a";
    trazo(ini, fin, color, 12);

    const medio = punto(ini + LONG_CANTON / 2);
    const fuera = { x: medio.x + (medio.x - GEO.cx) * 0.12, y: medio.y + (medio.y - GEO.cy) * 0.18 };
    ctx.fillStyle = "#8fa3c9";
    ctx.font = "12px Segoe UI, Arial";
    ctx.textAlign = "center";
    ctx.fillText(`C${c + 1}`, fuera.x, fuera.y + 4);
    if (estado.cantones[c].roto && (estado.cantones[c].detectado || !estado.atpActivo)) {
      ctx.fillStyle = "#e83e8c";
      ctx.font = "bold 20px Segoe UI, Arial";
      ctx.fillText("✕", medio.x, medio.y + 7);
    }

    // Señal a la entrada del cantón
    const p = punto(c * LONG_CANTON);
    const sx = p.x + (p.x - GEO.cx) * 0.07, sy = p.y + (p.y - GEO.cy) * 0.1;
    ctx.fillStyle = "#0b1220";
    ctx.beginPath(); ctx.arc(sx, sy, 7, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = colorSenal(c, ocup);
    ctx.beginPath(); ctx.arc(sx, sy, 5, 0, Math.PI * 2); ctx.fill();
  }

  // Estaciones
  ctx.font = "13px Segoe UI, Arial";
  ctx.fillStyle = "#d6e2ff";
  for (const est of ESTACIONES) {
    const p = punto(est.canton * LONG_CANTON + LONG_CANTON / 2);
    const dy = p.y < GEO.cy ? -52 : 60;
    ctx.fillText("🚉 " + est.nombre, p.x, p.y + dy);
  }

  // Autorizaciones de movimiento y trenes
  for (const tren of estado.trenes) {
    if (estado.atpActivo && !tren.incidente && tren.autoridad > 0) {
      ctx.globalAlpha = 0.55;
      trazo(tren.s + 20, tren.s + tren.autoridad, "#4ade80", 4);
      ctx.globalAlpha = 1;
    }
  }
  for (const tren of estado.trenes) {
    const seleccionado = tren.id === trenSeleccionado;
    if (seleccionado) trazo(tren.s - LONG_TREN - 20, tren.s + 20, "rgba(255,255,255,0.35)", 22);
    trazo(tren.s - LONG_TREN, tren.s, tren.incidente && parpadeo ? "#ef4444" : tren.color, 16);
    const p = punto(tren.s);
    const etiqueta = { x: GEO.cx + (p.x - GEO.cx) * 0.78, y: GEO.cy + (p.y - GEO.cy) * 0.62 };
    ctx.fillStyle = tren.color;
    ctx.font = "bold 13px Segoe UI, Arial";
    ctx.fillText(tren.id, etiqueta.x, etiqueta.y);
    ctx.fillStyle = "#d6e2ff";
    ctx.font = "12px Segoe UI, Arial";
    ctx.fillText(`${kmh(tren.v)} km/h`, etiqueta.x, etiqueta.y + 15);
  }

  // Centro: resumen
  ctx.fillStyle = "#8fa3c9";
  ctx.font = "13px Segoe UI, Arial";
  ctx.fillText("Línea de formación · 12 km · 12 cantones", GEO.cx, GEO.cy - 10);
  ctx.fillText(estado.atpActivo ? "Protección ATP en servicio" : "ATP DESACTIVADO (comparativa)", GEO.cx, GEO.cy + 14);
}

// ---------- DMI (velocímetro de cabina) ----------
const dmi = document.getElementById("dmi");
const dctx = dmi.getContext("2d");
const V_MAX_DMI = 200;
const angDe = v => (0.75 + 1.5 * Math.min(v, V_MAX_DMI) / V_MAX_DMI) * Math.PI;

function dibujarDMI() {
  const tren = estado.trenes.find(t => t.id === trenSeleccionado);
  const cx = 150, cy = 150, r = 120;
  dctx.clearRect(0, 0, 300, 300);

  dctx.lineWidth = 14;
  dctx.strokeStyle = "#1d2a47";
  dctx.beginPath(); dctx.arc(cx, cy, r, angDe(0), angDe(V_MAX_DMI)); dctx.stroke();

  const vPerm = kmh(tren.vPermitida);
  dctx.strokeStyle = tren.freno === "emergencia" ? "#ef4444" : "#4ade80";
  dctx.beginPath(); dctx.arc(cx, cy, r, angDe(0), angDe(vPerm)); dctx.stroke();

  dctx.fillStyle = "#8fa3c9";
  dctx.font = "11px Segoe UI, Arial";
  dctx.textAlign = "center";
  for (let v = 0; v <= V_MAX_DMI; v += 20) {
    const a = angDe(v);
    dctx.fillText(v, cx + (r - 26) * Math.cos(a), cy + (r - 26) * Math.sin(a) + 4);
  }

  const a = angDe(kmh(tren.v));
  dctx.strokeStyle = "#ffffff";
  dctx.lineWidth = 4;
  dctx.beginPath(); dctx.moveTo(cx, cy); dctx.lineTo(cx + (r - 10) * Math.cos(a), cy + (r - 10) * Math.sin(a)); dctx.stroke();
  dctx.fillStyle = "#ffffff";
  dctx.beginPath(); dctx.arc(cx, cy, 8, 0, Math.PI * 2); dctx.fill();

  dctx.font = "bold 30px Consolas, monospace";
  dctx.fillText(kmh(tren.v), cx, cy + 48);
  dctx.font = "12px Segoe UI, Arial";
  dctx.fillText("km/h", cx, cy + 64);

  let modo = estado.modoDegradado ? "SR · degradado" : "FS · supervisión completa";
  if (!estado.atpActivo) modo = "Sin protección ATP";
  if (tren.freno === "parado") modo = "Parado tras frenado de emergencia";
  if (tren.freno === "emergencia") modo = "FRENADO DE EMERGENCIA";
  if (tren.incidente) modo = "INCIDENTE";
  dctx.fillStyle = tren.freno === "emergencia" || tren.incidente ? "#ef4444" : "#8fa3c9";
  dctx.font = "bold 12px Segoe UI, Arial";
  dctx.fillText(modo, cx, cy + 92);
  dctx.fillStyle = "#8fa3c9";
  dctx.font = "12px Segoe UI, Arial";
  dctx.fillText(`Permitida ${vPerm} km/h · Autorización ${Math.round(tren.autoridad)} m`, cx, cy + 112);
}

// ---------- Paneles HTML ----------
function pintarTrenes() {
  const cont = document.getElementById("tabla-trenes");
  cont.innerHTML = estado.trenes.map(t => {
    let est = "En marcha";
    if (t.freno === "emergencia") est = "Emergencia";
    else if (t.incidente) est = "Incidente";
    else if (t.v < 0.5) est = "Parado";
    return `<div class="fila-tren ${t.id === trenSeleccionado ? "sel" : ""}" data-id="${t.id}" style="border-left-color:${t.color}">
      <b>${t.id}</b><span>C${cantonDe(t.s) + 1}</span><span>${kmh(t.v)} km/h</span><span>${est}</span></div>`;
  }).join("");
  document.getElementById("tren-sel").textContent = `Tren seleccionado: ${trenSeleccionado}`;
}

function pintarAlarmas() {
  const ul = document.getElementById("lista-alarmas");
  if (estado.alarmas.length === 0) {
    ul.innerHTML = `<li class="vacia">Sin alarmas activas</li>`;
    return;
  }
  ul.innerHTML = estado.alarmas.map(a => `<li class="${a.nivel === "aviso" ? "aviso" : ""} ${a.nueva ? "nueva" : ""}">${a.texto}</li>`).join("");
}

function pintarRegistro() {
  document.getElementById("registro").innerHTML = estado.registro.slice(0, 200).map(e =>
    `<tr class="${e.nivel}"><td>${e.t}</td><td>${e.tren}</td><td>${e.canton}</td><td>${e.evento}</td><td>${e.detalle}</td></tr>`).join("");
}

function pintarCabecera() {
  document.getElementById("reloj").textContent = reloj(estado.t);
  const modo = document.getElementById("modo");
  if (!estado.atpActivo) { modo.className = "insignia sinatp"; modo.textContent = "SIN PROTECCIÓN ATP"; }
  else if (estado.modoDegradado) { modo.className = "insignia degradado"; modo.textContent = "MODO DEGRADADO"; }
  else { modo.className = "insignia normal"; modo.textContent = "MODO NORMAL"; }
  const r = estado.resumen;
  document.getElementById("resultado").innerHTML =
    `<b>Resultado del ejercicio</b><br>Frenados de emergencia: ${r.emergencias} · Intervenciones ATP: ${r.intervenciones} · Incidentes: ` +
    `<span style="color:${r.incidentes ? "#f87171" : "#4ade80"}">${r.incidentes}</span>`;
}

function actualizarBotones() {
  document.getElementById("btn-degradado").textContent = estado.modoDegradado ? "Volver a modo normal" : "Activar modo degradado";
  document.getElementById("btn-atp").textContent = estado.atpActivo ? "Desactivar protección ATP" : "Activar protección ATP";
}

// ---------- Bucle principal ----------
function bucle(ahora) {
  if (ultimoInstante === null) ultimoInstante = ahora;
  const dtReal = Math.min(0.1, (ahora - ultimoInstante) / 1000);
  ultimoInstante = ahora;
  if (enMarcha) {
    let restante = dtReal * factorVel;
    while (restante > 0) {
      const dt = Math.min(0.05, restante);
      paso(dt);
      restante -= dt;
    }
  }
  dibujarLinea();
  dibujarDMI();
  pintarTrenes();
  pintarCabecera();
  requestAnimationFrame(bucle);
}

function reiniciar() {
  const esc = document.getElementById("escenario").value;
  estado = estadoInicial(esc);
  enMarcha = false;
  document.getElementById("btn-play").textContent = "▶ Iniciar";
  document.getElementById("desc-escenario").textContent = ESCENARIOS[esc].desc;
  registrar("-", null, "Inicio del ejercicio", document.getElementById("escenario").selectedOptions[0].textContent);
  pintarAlarmas();
  actualizarBotones();
}

// ---------- Eventos de la interfaz ----------
document.getElementById("btn-play").addEventListener("click", e => {
  enMarcha = !enMarcha;
  e.target.textContent = enMarcha ? "⏸ Pausar" : "▶ Continuar";
});
document.getElementById("btn-reset").addEventListener("click", reiniciar);
document.getElementById("escenario").addEventListener("change", reiniciar);
document.querySelectorAll(".vel-btn").forEach(b => b.addEventListener("click", () => {
  factorVel = Number(b.dataset.vel);
  document.querySelectorAll(".vel-btn").forEach(x => x.classList.toggle("activo", x === b));
}));
document.getElementById("btn-rotura").addEventListener("click", () => provocarRotura());
document.getElementById("btn-reparar").addEventListener("click", repararTodo);
document.getElementById("btn-degradado").addEventListener("click", () => cambiarDegradado(!estado.modoDegradado));
document.getElementById("btn-atp").addEventListener("click", () => cambiarATP(!estado.atpActivo));
document.getElementById("btn-reconocer").addEventListener("click", () => {
  estado.alarmas = [];
  registrar("-", null, "Alarmas reconocidas", "El operador del puesto de mando reconoce las alarmas");
  pintarAlarmas();
});
document.getElementById("tabla-trenes").addEventListener("click", e => {
  const fila = e.target.closest(".fila-tren");
  if (fila) trenSeleccionado = fila.dataset.id;
});
document.getElementById("btn-descargar").addEventListener("click", () => {
  const blob = new Blob([JSON.stringify(estado.registro.slice().reverse(), null, 2)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "caja-negra-salva-vias.json";
  a.click();
});

// Clic en la línea: seleccionar tren o romper/reparar un cantón
lienzo.addEventListener("click", e => {
  const rect = lienzo.getBoundingClientRect();
  const x = (e.clientX - rect.left) * lienzo.width / rect.width;
  const y = (e.clientY - rect.top) * lienzo.height / rect.height;
  let mejor = null, dMin = 25;
  for (let s = 0; s < LONG_LINEA; s += 25) {
    const p = punto(s);
    const d = Math.hypot(p.x - x, p.y - y);
    if (d < dMin) { dMin = d; mejor = s; }
  }
  if (mejor === null) return;
  const tren = estado.trenes.find(t => distanciaAdelante(mejor, t.s) <= LONG_TREN);
  if (tren) { trenSeleccionado = tren.id; return; }
  const c = cantonDe(mejor);
  if (estado.cantones[c].roto) {
    estado.cantones[c].roto = false;
    estado.cantones[c].detectado = false;
    registrar("-", c, "Vía reparada", "El instructor repara el cantón");
  } else {
    romperCanton(c);
  }
});

reiniciar();
requestAnimationFrame(bucle);
