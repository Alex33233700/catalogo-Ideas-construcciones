// 1. Configuración de fuentes de datos y contacto (SIN valores de tasa quemados)
const URL_CSV = "https://docs.google.com/spreadsheets/d/e/2PACX-1vQXVmccx3csnF8u020PbM6joUzE7cSUInLA5DkVq4AXn_rrJXz32NyE6jv15_ky9saHVOHHJACV4MJQ/pub?gid=0&single=true&output=csv";
const TELEFONO_WHATSAPP = "584120576310";
const IMAGEN_RESPALDO = "img/logo.png";
const SVG_EMERGENCIA = "data:image/svg+xml;charset=UTF-8," + encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" width="300" height="200" viewBox="0 0 300 200">
    <rect width="300" height="200" fill="#e2e8f0"/>
    <text x="50%" y="46%" dominant-baseline="middle" text-anchor="middle" fill="#1e3a8a" font-family="sans-serif" font-weight="bold" font-size="16">Ideas y Construcciones</text>
    <text x="50%" y="60%" dominant-baseline="middle" text-anchor="middle" fill="#475569" font-family="sans-serif" font-size="12">Imagen no disponible</text>
  </svg>`
);

// Claves de almacenamiento local
const KEY_CARRITO = "pedidoIdeasConstrucciones";
const KEY_TASA = "ultimaTasaBCV_API";
const KEY_TASA_TS = "ultimaTasaBCV_API_TS";
const KEY_INVENTARIO_CACHE = "cacheInventarioIdeas";
const MAX_ANTIGUEDAD_TASA_MS = 7 * 24 * 60 * 60 * 1000; // Máximo 7 días de respaldo offline

// Limpia claves de versiones anteriores que pudieran tener valores de prueba
try {
  localStorage.removeItem("ultimaTasaBCV");
} catch (e) {}

// Recupera únicamente una tasa previamente obtenida de las fuentes en línea (nunca un valor fijo del código)
function obtenerTasaCacheAPI() {
  try {
    const valorGuardado = parseFloat(localStorage.getItem(KEY_TASA));
    const timestampGuardado = parseInt(localStorage.getItem(KEY_TASA_TS), 10);
    if (
      Number.isFinite(valorGuardado) &&
      valorGuardado > 0 &&
      Number.isFinite(timestampGuardado) &&
      Date.now() - timestampGuardado <= MAX_ANTIGUEDAD_TASA_MS
    ) {
      return valorGuardado;
    }
  } catch (e) {}
  return null;
}

// Estado global
let todosLosProductos = [];
let tasaActual = obtenerTasaCacheAPI();
let ultimoTextoWhatsApp = "";
let consultandoTasa = false;

let carritoPedido = {};
try {
  const guardado = JSON.parse(localStorage.getItem(KEY_CARRITO));
  if (guardado && typeof guardado === "object" && !Array.isArray(guardado)) {
    carritoPedido = guardado;
  }
} catch (e) {
  carritoPedido = {};
}

// Utilidades de seguridad y normalización
function escaparHTML(texto) {
  return String(texto ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function normalizarTexto(texto) {
  return String(texto ?? "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function formatearBolivares(monto) {
  const numeroSeguro = Number.isFinite(monto) ? monto : 0;
  return numeroSeguro.toLocaleString("es-VE", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  });
}

function guardarCarrito() {
  try {
    if (Object.keys(carritoPedido).length === 0) {
      localStorage.removeItem(KEY_CARRITO);
    } else {
      localStorage.setItem(KEY_CARRITO, JSON.stringify(carritoPedido));
    }
  } catch (e) {
    // Evita bloqueo en modo incógnito estricto
  }
}

// Fetch rápido con corte automático y sin caché vieja
async function fetchConTimeout(url, ms = 3500, tipo = "json", evitarCache = false) {
  const controlador = new AbortController();
  const temporizador = setTimeout(() => controlador.abort(), ms);
  const urlFinal = evitarCache
    ? `${url}${url.includes("?") ? "&" : "?"}_ts=${Date.now()}`
    : url;

  try {
    const res = await fetch(urlFinal, {
      signal: controlador.signal,
      cache: evitarCache ? "no-store" : "default"
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return tipo === "text" ? await res.text() : await res.json();
  } finally {
    clearTimeout(temporizador);
  }
}

// 2. Consulta directa al portal oficial del BCV + fuentes en vivo, guardando la última respuesta real
function actualizarTextoTasa(estado = "cargando") {
  const indicadorTasa = document.getElementById("indicador-tasa");
  if (!indicadorTasa) return;

  if (Number.isFinite(tasaActual) && tasaActual > 0) {
    indicadorTasa.textContent = `Tasa BCV: Bs. ${formatearBolivares(tasaActual)} (Aprox.)`;
    return;
  }

  if (estado === "error") {
    indicadorTasa.textContent = "Consultar precio en Bs. en tienda";
  } else {
    indicadorTasa.textContent = "Sincronizando tasa BCV...";
  }
}

async function consultarPortalBCVDirecto() {
  const proxyUrl = `https://api.allorigins.win/get?url=${encodeURIComponent("https://www.bcv.org.ve/")}`;
  const data = await fetchConTimeout(proxyUrl, 4500, "json", true);
  const html = data?.contents || "";
  const match = html.match(/id=["']dolar["'][\s\S]*?<strong>\s*([0-9.,]+)\s*<\/strong>/i);
  if (!match || !match[1]) throw new Error("No se encontró tasa en BCV");

  const numeroLimpio = parseFloat(match[1].replace(/\./g, "").replace(",", "."));
  if (!numeroLimpio || isNaN(numeroLimpio) || numeroLimpio <= 0) throw new Error("Valor BCV inválido");
  return numeroLimpio;
}

async function actualizarTasaEnSegundoPlano() {
  if (consultandoTasa) return;
  consultandoTasa = true;
  actualizarTextoTasa("cargando");

  const consultas = [
    // Fuente 1: Portal oficial del BCV directo
    consultarPortalBCVDirecto(),
    // Fuente 2: RafnixG BCV API
    fetchConTimeout("https://bcv-api.rafnixg.dev/rates/", 3000, "json", true).then((data) => {
      const val = parseFloat(data?.dollar ?? data?.USD ?? data?.usd);
      if (!val || isNaN(val) || val <= 0) throw new Error("Dato inválido");
      return val;
    }),
    // Fuente 3: Chitty BCV API (tasa vigente o siguiente día hábil)
    fetchConTimeout("https://chitty400.github.io/chitty-bcv-api/latest.json", 3000, "json", true).then((data) => {
      const val = parseFloat(data?.next?.usd ?? data?.usd?.rate ?? data?.usd ?? data?.promedio);
      if (!val || isNaN(val) || val <= 0) throw new Error("Dato inválido");
      return val;
    }),
    // Fuente 4: DolarApi Oficial
    fetchConTimeout("https://ve.dolarapi.com/v1/dolares/oficial", 3000, "json", true).then((data) => {
      const val = parseFloat(data?.promedio ?? data?.venta);
      if (!val || isNaN(val) || val <= 0) throw new Error("Dato inválido");
      return val;
    })
  ];

  try {
    const resultados = await Promise.allSettled(consultas);
    const valoresValidos = resultados
      .filter((r) => r.status === "fulfilled" && Number.isFinite(r.value) && r.value > 0)
      .map((r) => r.value);

    if (valoresValidos.length > 0) {
      const tasaNueva = Math.max(...valoresValidos);
      const cambio = !tasaActual || Math.abs(tasaActual - tasaNueva) >= 0.001;
      tasaActual = tasaNueva;

      try {
        localStorage.setItem(KEY_TASA, tasaActual.toString());
        localStorage.setItem(KEY_TASA_TS, Date.now().toString());
      } catch (e) {}

      actualizarTextoTasa("ok");
      if (cambio && todosLosProductos.length > 0) {
        filtrarCatalogo();
      }
      actualizarPanelPedido();
    } else {
      // Si fallan todas las fuentes, conserva la última tasa guardada (si existe y no expiró)
      tasaActual = obtenerTasaCacheAPI();
      actualizarTextoTasa("error");
      if (todosLosProductos.length > 0) {
        filtrarCatalogo();
      }
      actualizarPanelPedido();
    }
  } catch (error) {
    tasaActual = obtenerTasaCacheAPI();
    actualizarTextoTasa("error");
  } finally {
    consultandoTasa = false;
  }
}

// Sincronización automática cada 3 minutos, al volver a la pestaña o al recuperar señal
setInterval(actualizarTasaEnSegundoPlano, 3 * 60 * 1000);

document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") {
    actualizarTasaEnSegundoPlano();
  }
});

window.addEventListener("online", () => {
  actualizarTasaEnSegundoPlano();
});

// 3. Arranque del catálogo con respaldo local si falla la conexión
async function iniciarCatalogo() {
  actualizarTasaEnSegundoPlano();

  const contenedorProductos = document.getElementById("lista-productos");
  if (!contenedorProductos) return;
  contenedorProductos.innerHTML = `<p class="sin-resultados">Cargando inventario...</p>`;

  let productosCrudos = [];
  let usandoCacheLocal = false;

  try {
    const textoCSV = await fetchConTimeout(URL_CSV, 5000, "text");
    productosCrudos = parsearCSV(textoCSV);

    if (productosCrudos.length === 0) {
      throw new Error("Sin productos válidos");
    }

    try {
      localStorage.setItem(KEY_INVENTARIO_CACHE, JSON.stringify(productosCrudos));
    } catch (e) {}
  } catch (error) {
    try {
      const cacheGuardado = JSON.parse(localStorage.getItem(KEY_INVENTARIO_CACHE));
      if (Array.isArray(cacheGuardado) && cacheGuardado.length > 0) {
        productosCrudos = cacheGuardado;
        usandoCacheLocal = true;
      }
    } catch (e) {}

    if (productosCrudos.length === 0) {
      contenedorProductos.innerHTML = `
        <div class="sin-resultados">
          <p><strong>Problema de conexión</strong></p>
          <p>Revisa tu conexión a internet e intenta de nuevo para cargar el catálogo.</p>
          <button type="button" class="btn-recuperado-ver" onclick="location.reload()">Reintentar</button>
        </div>
      `;
      return;
    }
  }

  todosLosProductos = productosCrudos
    .sort((a, b) => a.prioridad - b.prioridad)
    .map((prod, index) => ({ ...prod, id: index }));

  // Purgar productos del carrito que ya no existan o tengan precio 0
  const nombresValidos = new Set(todosLosProductos.filter((p) => p.precio > 0).map((p) => p.nombre));
  let huboCambiosCarrito = false;
  for (const nombreGuardado of Object.keys(carritoPedido)) {
    const cant = parseInt(carritoPedido[nombreGuardado], 10);
    if (!nombresValidos.has(nombreGuardado) || isNaN(cant) || cant <= 0) {
      delete carritoPedido[nombreGuardado];
      huboCambiosCarrito = true;
    } else {
      carritoPedido[nombreGuardado] = cant;
    }
  }
  if (huboCambiosCarrito) guardarCarrito();

  actualizarOpcionesCategorias(todosLosProductos);
  dibujarProductos(todosLosProductos);
  actualizarPanelPedido();
  mostrarAvisoPedidoGuardado();

  if (usandoCacheLocal) {
    mostrarAvisoRespaldoOffline();
  }
}

function mostrarAvisoRespaldoOffline() {
  const main = document.querySelector("main");
  if (!main || document.getElementById("aviso-offline")) return;
  main.insertAdjacentHTML(
    "afterbegin",
    `<div id="aviso-offline" class="aviso-offline">
      ⚠️ Mostrando copia guardada del catálogo por conexión lenta. Los precios finales se confirman por WhatsApp.
    </div>`
  );
}

// Llena el menú de categorías unificando tildes/mayúsculas para no duplicar opciones
function actualizarOpcionesCategorias(productos) {
  const selectCategoria = document.getElementById("filtro-categoria");
  if (!selectCategoria) return;

  const categoriasBase = [
    "Cerrajeria y Tornilleria",
    "Construccion",
    "Electricidad",
    "Herramientas",
    "Herreria y Acero",
    "Pinturas y Acabados",
    "Plomeria"
  ];

  const mapaUnicas = new Map();
  for (const cat of [...categoriasBase, ...productos.map((p) => p.categoria)]) {
    const limpio = String(cat || "").replace(/\s+/g, " ").trim();
    if (!limpio) continue;
    const clave = normalizarTexto(limpio);
    if (!mapaUnicas.has(clave)) {
      mapaUnicas.set(clave, limpio);
    }
  }

  const ordenadas = [...mapaUnicas.values()].sort((a, b) => a.localeCompare(b, "es"));

  selectCategoria.innerHTML =
    `<option value="todas">Todas las categorías</option>` +
    ordenadas
      .map((cat) => `<option value="${escaparHTML(normalizarTexto(cat))}">${escaparHTML(cat)}</option>`)
      .join("");
}

// 4. Parsear CSV blindado contra comas decimales, símbolos $ y filas corruptas
function parsearCSV(texto) {
  const lineas = texto.trim().split(/\r?\n/);
  const productos = [];

  for (let i = 1; i < lineas.length; i++) {
    const linea = lineas[i].trim();
    if (!linea) continue;

    const columnas = linea.split(/,(?=(?:(?:[^"]*"){2})*[^"]*$)/);
    const limpiar = (valor) => (valor ? valor.replace(/^"|"$/g, "").replace(/\s+/g, " ").trim() : "");

    const nombre = limpiar(columnas[0]);
    const categoria = limpiar(columnas[1]) || "General";

    // Convierte "$12,50" o "12.50" en número 12.5
    const precioTexto = limpiar(columnas[2])
      .replace(/[^0-9,.-]/g, "")
      .replace(",", ".");
    const precioParsed = parseFloat(precioTexto);
    const precio = Number.isFinite(precioParsed) && precioParsed >= 0 ? precioParsed : 0;

    const prioridadParsed = parseInt(limpiar(columnas[3]), 10);
    const prioridad = Number.isFinite(prioridadParsed) && prioridadParsed > 0 ? prioridadParsed : 3;

    const imagen = limpiar(columnas[4]);

    if (nombre) {
      productos.push({ nombre, categoria, precio, prioridad, imagen });
    }
  }

  return productos;
}

// 5. Dibujar tarjetas del catálogo
function dibujarProductos(lista) {
  const contenedorProductos = document.getElementById("lista-productos");
  if (!contenedorProductos) return;

  if (lista.length === 0) {
    contenedorProductos.innerHTML = `
      <div class="sin-resultados">
        <p>No encontramos productos que coincidan con tu búsqueda.</p>
      </div>
    `;
    return;
  }

  const hayTasa = Number.isFinite(tasaActual) && tasaActual > 0;

  contenedorProductos.innerHTML = lista
    .map((prod) => {
      const textoBolivares = hayTasa
        ? `Aprox. Bs. ${formatearBolivares(prod.precio * tasaActual)}`
        : "Consultar precio en Bs. en tienda";
      const fotoSrc = prod.imagen ? escaparHTML(prod.imagen) : IMAGEN_RESPALDO;
      const cantidadEnPedido = carritoPedido[prod.nombre] || 0;
      const nombreSeguro = escaparHTML(prod.nombre);
      const categoriaSegura = escaparHTML(prod.categoria);

      const controlHtml =
        cantidadEnPedido > 0
          ? `
            <div class="control-cantidad">
              <button type="button" class="btn-qty" data-accion="restar" data-id="${prod.id}">−</button>
              <span class="qty-valor">${cantidadEnPedido} en lista</span>
              <button type="button" class="btn-qty" data-accion="sumar" data-id="${prod.id}">+</button>
            </div>
          `
          : `
            <button type="button" class="btn-agregar" data-accion="sumar" data-id="${prod.id}">
              + Agregar al pedido
            </button>
          `;

      return `
        <article class="tarjeta">
          <div>
            <div class="tarjeta-top">
              <span class="categoria-tag">${categoriaSegura}</span>
              ${prod.prioridad === 1 ? '<span class="estado disponible">Destacado</span>' : ""}
            </div>

            <div class="tarjeta-img-box">
              <img 
                src="${fotoSrc}" 
                alt="${nombreSeguro}" 
                loading="lazy"
                onerror="if(!this.dataset.fallo1){this.dataset.fallo1='1';this.src='${IMAGEN_RESPALDO}';}else{this.onerror=null;this.src='${SVG_EMERGENCIA}';}"
              >
            </div>

            <h3>${nombreSeguro}</h3>
          </div>

          <div class="precio-box">
            <div class="precio-fila-usd">
              <p class="precio">$${prod.precio.toFixed(2)}</p>
              <span class="unidad">Ref. USD</span>
            </div>
            <p class="precio-bs">${textoBolivares}</p>

            <div class="accion-producto">
              ${controlHtml}
            </div>
          </div>
        </article>
      `;
    })
    .join("");
}

// 6. Abrir y cerrar panel lateral del carrito
function abrirPanelPedido() {
  const panel = document.getElementById("panel-pedido");
  const overlay = document.getElementById("overlay-pedido");
  if (panel) panel.classList.remove("oculto");
  if (overlay) overlay.classList.remove("oculto");
}

function cerrarPanelPedido() {
  const panel = document.getElementById("panel-pedido");
  const overlay = document.getElementById("overlay-pedido");
  if (panel) panel.classList.add("oculto");
  if (overlay) overlay.classList.add("oculto");
}

// 7. Gestión de cantidades
function cambiarCantidadProducto(idProducto, delta) {
  const producto = todosLosProductos.find((p) => p.id === idProducto);
  if (!producto) return;

  const actual = carritoPedido[producto.nombre] || 0;
  const nuevaCantidad = actual + delta;

  if (nuevaCantidad <= 0) {
    delete carritoPedido[producto.nombre];
  } else {
    carritoPedido[producto.nombre] = nuevaCantidad;
  }

  guardarCarrito();
  filtrarCatalogo();
  actualizarPanelPedido();
}

// 8. Actualizar totales, badge del botón flotante y contenido del panel
function actualizarPanelPedido() {
  const pedidoItemsContenedor = document.getElementById("pedido-items-contenedor");
  const pedidoContadorBadge = document.getElementById("pedido-contador-badge");
  const pedidoTotalUsd = document.getElementById("pedido-total-usd");
  const pedidoTotalBs = document.getElementById("pedido-total-bs");
  const btnVaciarPedido = document.getElementById("btn-vaciar-pedido");
  const btnEnviarWhatsapp = document.getElementById("btn-enviar-whatsapp");
  const btnCopiarPedido = document.getElementById("btn-copiar-pedido");
  const carritoBadge = document.getElementById("carrito-badge");
  const carritoTotalPill = document.getElementById("carrito-total-pill");

  const entradas = Object.entries(carritoPedido);
  let totalArticulos = 0;
  let totalUsd = 0;
  const itemsHtml = [];
  const lineasMensaje = [];

  for (const [nombre, cantidad] of entradas) {
    const producto = todosLosProductos.find((p) => p.nombre === nombre);
    if (!producto) continue;

    const subtotalUsd = producto.precio * cantidad;
    totalArticulos += cantidad;
    totalUsd += subtotalUsd;

    itemsHtml.push(`
      <div class="pedido-item">
        <div class="pedido-item-info">
          <span class="pedido-item-nombre">${escaparHTML(producto.nombre)}</span>
          <span class="pedido-item-subtotal">$${subtotalUsd.toFixed(2)}</span>
        </div>
        <div class="pedido-item-controles">
          <span>$${producto.precio.toFixed(2)} c/u</span>
          <div class="mini-stepper">
            <button type="button" data-accion="restar" data-id="${producto.id}">−</button>
            <span>${cantidad}</span>
            <button type="button" data-accion="sumar" data-id="${producto.id}">+</button>
          </div>
        </div>
      </div>
    `);

    lineasMensaje.push(`• ${cantidad}x ${producto.nombre} ($${subtotalUsd.toFixed(2)})`);
  }

  const hayTasa = Number.isFinite(tasaActual) && tasaActual > 0;
  const totalBs = hayTasa ? totalUsd * tasaActual : 0;

  if (carritoBadge) carritoBadge.textContent = totalArticulos;
  if (carritoTotalPill) carritoTotalPill.textContent = `$${totalUsd.toFixed(2)}`;
  if (pedidoContadorBadge) pedidoContadorBadge.textContent = totalArticulos;
  if (pedidoTotalUsd) pedidoTotalUsd.textContent = `$${totalUsd.toFixed(2)}`;
  if (pedidoTotalBs) {
    pedidoTotalBs.textContent = hayTasa
      ? `Aprox. Bs. ${formatearBolivares(totalBs)}`
      : "Consultar precio en Bs. en tienda";
  }

  if (!pedidoItemsContenedor) return;

  if (totalArticulos === 0) {
    ultimoTextoWhatsApp = "";
    pedidoItemsContenedor.innerHTML = `<p class="pedido-vacio">Tu lista de pedido está vacía. Agrega productos del catálogo para cotizarlos.</p>`;
    if (btnVaciarPedido) btnVaciarPedido.classList.add("oculto");
    if (btnCopiarPedido) btnCopiarPedido.classList.add("oculto");
    if (btnEnviarWhatsapp) {
      btnEnviarWhatsapp.href = "#";
      btnEnviarWhatsapp.classList.add("deshabilitado");
    }
    return;
  }

  pedidoItemsContenedor.innerHTML = itemsHtml.join("");
  if (btnVaciarPedido) btnVaciarPedido.classList.remove("oculto");
  if (btnCopiarPedido) btnCopiarPedido.classList.remove("oculto");

  const lineaTotalBs = hayTasa
    ? `*Total Aprox. Bs.:* Bs. ${formatearBolivares(totalBs)} (Tasa BCV Ref.: Bs. ${formatearBolivares(tasaActual)} Aprox.)`
    : `*Monto en Bs.:* Consultar precio en Bs. en tienda`;

  ultimoTextoWhatsApp = [
    "Hola *Ideas y Construcciones*, deseo cotizar el siguiente pedido:",
    "",
    ...lineasMensaje,
    "",
    `*Total Ref. USD:* $${totalUsd.toFixed(2)}`,
    lineaTotalBs,
    "",
    "Quedo atento. ¡Gracias!"
  ].join("\n");

  if (btnEnviarWhatsapp) {
    btnEnviarWhatsapp.href = `https://wa.me/${TELEFONO_WHATSAPP}?text=${encodeURIComponent(ultimoTextoWhatsApp)}`;
    btnEnviarWhatsapp.classList.remove("deshabilitado");
  }
}

// 9. Escuchador global único para todos los clics
document.addEventListener("click", async (evento) => {
  const btnCantidad = evento.target.closest("button[data-accion]");
  if (btnCantidad) {
    const id = parseInt(btnCantidad.dataset.id, 10);
    const accion = btnCantidad.dataset.accion;
    if (!isNaN(id)) {
      cambiarCantidadProducto(id, accion === "sumar" ? 1 : -1);
    }
    return;
  }

  if (evento.target.closest("#btn-carrito-flotante")) {
    abrirPanelPedido();
    return;
  }

  if (evento.target.closest("#btn-cerrar-panel") || evento.target.id === "overlay-pedido") {
    cerrarPanelPedido();
    return;
  }

  if (evento.target.closest("#btn-vaciar-pedido")) {
    carritoPedido = {};
    guardarCarrito();
    document.getElementById("aviso-pedido-recuperado")?.remove();
    filtrarCatalogo();
    actualizarPanelPedido();
    return;
  }

  if (evento.target.closest("#btn-ver-recuperado")) {
    abrirPanelPedido();
    return;
  }

  if (evento.target.closest("#btn-descartar-recuperado")) {
    carritoPedido = {};
    guardarCarrito();
    document.getElementById("aviso-pedido-recuperado")?.remove();
    filtrarCatalogo();
    actualizarPanelPedido();
    return;
  }

  // Botón de respaldo: Copiar pedido al portapapeles
  const btnCopiar = evento.target.closest("#btn-copiar-pedido");
  if (btnCopiar && ultimoTextoWhatsApp) {
    try {
      await navigator.clipboard.writeText(ultimoTextoWhatsApp);
      const textoOriginal = btnCopiar.textContent;
      btnCopiar.textContent = "✅ ¡Pedido copiado!";
      setTimeout(() => {
        btnCopiar.textContent = textoOriginal;
      }, 2000);
    } catch (e) {
      alert("No se pudo copiar automáticamente. Usa el botón verde de WhatsApp.");
    }
    return;
  }

  // Limpiar carrito automáticamente al enviar pedido por WhatsApp
  const btnWhatsapp = evento.target.closest("#btn-enviar-whatsapp");
  if (btnWhatsapp && !btnWhatsapp.classList.contains("deshabilitado")) {
    setTimeout(() => {
      carritoPedido = {};
      guardarCarrito();
      document.getElementById("aviso-pedido-recuperado")?.remove();
      filtrarCatalogo();
      actualizarPanelPedido();
      cerrarPanelPedido();
    }, 450);
  }
});

// 10. Filtrado inteligente en tiempo real (ignora tildes y mayúsculas)
function filtrarCatalogo() {
  const inputBuscador = document.getElementById("buscador");
  const selectCategoria = document.getElementById("filtro-categoria");
  const textoBusqueda = normalizarTexto(inputBuscador ? inputBuscador.value : "");
  const categoriaSeleccionada = selectCategoria ? selectCategoria.value : "todas";

  const filtrados = todosLosProductos.filter((prod) => {
    const coincideTexto = normalizarTexto(prod.nombre).includes(textoBusqueda);
    const coincideCategoria =
      categoriaSeleccionada === "todas" || normalizarTexto(prod.categoria) === categoriaSeleccionada;

    return coincideTexto && coincideCategoria;
  });

  dibujarProductos(filtrados);
}

document.addEventListener("input", (e) => {
  if (e.target && e.target.id === "buscador") filtrarCatalogo();
});

document.addEventListener("change", (e) => {
  if (e.target && e.target.id === "filtro-categoria") filtrarCatalogo();
});

// 11. Inyecta botón de copiar pedido y garantiza interfaz del carrito
function asegurarInterfazCarrito() {
  if (!document.getElementById("btn-carrito-flotante")) {
    const htmlCarrito = `
      <button type="button" id="btn-carrito-flotante" class="btn-carrito-flotante" aria-label="Ver lista de pedido">
        <span class="carrito-icono">🛒</span>
        <span class="carrito-texto">Lista de pedido</span>
        <span id="carrito-badge" class="carrito-badge">0</span>
        <span id="carrito-total-pill" class="carrito-total-pill">$0.00</span>
      </button>

      <div id="overlay-pedido" class="overlay-pedido oculto"></div>

      <aside id="panel-pedido" class="panel-pedido oculto" aria-label="Lista de pedido">
        <div class="panel-pedido-header">
          <div class="panel-titulo-grupo">
            <h2>🛒 Lista de pedido</h2>
            <span id="pedido-contador-badge" class="pedido-contador-badge">0</span>
          </div>
          <div class="panel-header-acciones">
            <button type="button" id="btn-vaciar-pedido" class="btn-vaciar-lista oculto" title="Vaciar lista">
              Vaciar
            </button>
            <button type="button" id="btn-cerrar-panel" class="btn-cerrar-panel" aria-label="Cerrar lista">
              ✕
            </button>
          </div>
        </div>

        <div id="pedido-items-contenedor" class="pedido-items">
          <p class="pedido-vacio">Tu lista de pedido está vacía. Agrega productos del catálogo para cotizarlos.</p>
        </div>

        <div class="panel-pedido-footer">
          <div class="pedido-fila-total">
            <span>Total Ref. USD:</span>
            <strong id="pedido-total-usd" class="total-usd-valor">$0.00</strong>
          </div>
          <div class="pedido-fila-total">
            <span>Aprox. en Bs.:</span>
            <strong id="pedido-total-bs" class="total-bs-valor">Bs. 0,00</strong>
          </div>

          <p class="pedido-nota-bcv">
            El monto en Bs. es aproximado y referencial; el precio final puede variar según la tasa BCV vigente al momento de la compra.
          </p>

          <a
            id="btn-enviar-whatsapp"
            href="#"
            target="_blank"
            rel="noopener noreferrer"
            class="btn-whatsapp-lateral deshabilitado"
          >
            <svg viewBox="0 0 32 32" width="22" height="22" fill="currentColor" aria-hidden="true">
              <path d="M16.004 3.2c-7.06 0-12.8 5.74-12.8 12.8 0 2.256.59 4.46 1.71 6.402L3.1 29.02l6.79-1.78a12.74 12.74 0 0 0 6.114 1.56h.006c7.058 0 12.796-5.74 12.796-12.8 0-3.42-1.332-6.636-3.75-9.054A12.716 12.716 0 0 0 16.004 3.2zm0 23.436h-.004a10.61 10.61 0 0 1-5.41-1.482l-.388-.23-4.03 1.056 1.076-3.928-.252-.402a10.59 10.59 0 0 1-1.626-5.65c0-5.864 4.772-10.636 10.64-10.636 2.84 0 5.51 1.108 7.518 3.116a10.566 10.566 0 0 1 3.116 7.524c0 5.866-4.774 10.632-10.634 10.632zm5.834-7.968c-.32-.16-1.892-.934-2.186-1.04-.292-.106-.506-.16-.72.16-.212.32-.824 1.04-1.01 1.254-.186.212-.372.24-.692.08-.32-.16-1.35-.498-2.572-1.588-.95-.848-1.592-1.896-1.778-2.216-.186-.32-.02-.492.14-.652.144-.142.32-.372.48-.558.16-.186.212-.32.32-.532.106-.214.052-.4-.026-.56-.08-.16-.72-1.734-.986-2.374-.26-.624-.524-.54-.72-.55l-.614-.01c-.214 0-.56.08-.852.4-.294.32-1.12 1.094-1.12 2.668 0 1.574 1.146 3.094 1.306 3.308.16.212 2.256 3.444 5.464 4.83.764.33 1.36.526 1.824.674.766.244 1.464.21 2.016.126.614-.092 1.892-.774 2.158-1.52.266-.748.266-1.388.186-1.52-.08-.134-.292-.214-.612-.374z"/>
            </svg>
            <span>Enviar pedido por WhatsApp</span>
          </a>
        </div>
      </aside>
    `;
    document.body.insertAdjacentHTML("beforeend", htmlCarrito);
  }

  // Asegura que el botón de copiar pedido exista dentro del footer del panel
  const footerPanel = document.querySelector(".panel-pedido-footer");
  if (footerPanel && !document.getElementById("btn-copiar-pedido")) {
    footerPanel.insertAdjacentHTML(
      "beforeend",
      `<button type="button" id="btn-copiar-pedido" class="btn-copiar-pedido oculto">
        📋 Copiar lista de pedido
      </button>`
    );
  }
}

// 12. Banner de pedido recuperado si el usuario cerró la pestaña o recargó sin enviar
function mostrarAvisoPedidoGuardado() {
  const entradas = Object.entries(carritoPedido);
  if (entradas.length === 0) return;

  let totalArticulos = 0;
  let totalUsd = 0;

  for (const [nombre, cantidad] of entradas) {
    const prod = todosLosProductos.find((p) => p.nombre === nombre);
    if (prod) {
      totalArticulos += cantidad;
      totalUsd += prod.precio * cantidad;
    }
  }

  if (totalArticulos === 0) return;

  const main = document.querySelector("main");
  if (!main || document.getElementById("aviso-pedido-recuperado")) return;

  const bannerHtml = `
    <div id="aviso-pedido-recuperado" class="aviso-recuperado">
      <div class="aviso-recuperado-texto">
        <strong>🛒 Tienes un pedido guardado sin enviar:</strong>
        <span>${totalArticulos} artículo(s) · Ref. $${totalUsd.toFixed(2)}</span>
      </div>
      <div class="aviso-recuperado-acciones">
        <button type="button" id="btn-ver-recuperado" class="btn-recuperado-ver">Ver pedido</button>
        <button type="button" id="btn-descartar-recuperado" class="btn-recuperado-borrar">Descartar</button>
      </div>
    </div>
  `;

  main.insertAdjacentHTML("afterbegin", bannerHtml);
}

// Arrancamos la aplicación
asegurarInterfazCarrito();
iniciarCatalogo();