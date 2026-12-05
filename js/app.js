// 1. Configuración de fuentes de datos y contacto
const URL_CSV = "https://docs.google.com/spreadsheets/d/e/2PACX-1vQXVmccx3csnF8u020PbM6joUzE7cSUInLA5DkVq4AXn_rrJXz32NyE6jv15_ky9saHVOHHJACV4MJQ/pub?gid=0&single=true&output=csv";
const TELEFONO_WHATSAPP = "584120576310";
const TASA_RESPALDO = 52.50;
const IMAGEN_RESPALDO = "img/logo.png";

// Estado global
let todosLosProductos = [];
let tasaActual = parseFloat(localStorage.getItem("ultimaTasaBCV")) || TASA_RESPALDO;

let carritoPedido = {};
try {
  const guardado = JSON.parse(localStorage.getItem("pedidoIdeasConstrucciones"));
  if (guardado && typeof guardado === "object" && !Array.isArray(guardado)) {
    carritoPedido = guardado;
  }
} catch (e) {
  carritoPedido = {};
}

// Formateo regional de bolívares
function formatearBolivares(monto) {
  return monto.toLocaleString("es-VE", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  });
}

// Fetch rápido con corte automático
async function fetchRapido(url, ms = 2500) {
  const controlador = new AbortController();
  const temporizador = setTimeout(() => controlador.abort(), ms);
  try {
    const res = await fetch(url, { signal: controlador.signal });
    if (!res.ok) throw new Error("Error HTTP");
    return await res.json();
  } finally {
    clearTimeout(temporizador);
  }
}

// 2. Consulta APIs BCV en segundo plano
async function actualizarTasaEnSegundoPlano() {
  const indicadorTasa = document.getElementById("indicador-tasa");
  if (indicadorTasa) {
    indicadorTasa.textContent = `Tasa BCV: Bs. ${formatearBolivares(tasaActual)} (Aprox.)`;
  }

  const consultas = [
    fetchRapido("https://ve.dolarapi.com/v1/dolares/oficial").then((data) => {
      const val = parseFloat(data?.promedio ?? data?.venta);
      if (!val || isNaN(val)) throw new Error("Dato inválido");
      return val;
    }),
    fetchRapido("https://chitty400.github.io/chitty-bcv-api/latest.json").then((data) => {
      const val = parseFloat(data?.usd?.rate ?? data?.usd ?? data?.promedio);
      if (!val || isNaN(val)) throw new Error("Dato inválido");
      return val;
    })
  ];

  try {
    const tasaNueva = await Promise.any(consultas);
    if (tasaNueva > 0) {
      tasaActual = tasaNueva;
      localStorage.setItem("ultimaTasaBCV", tasaActual.toString());
      if (indicadorTasa) {
        indicadorTasa.textContent = `Tasa BCV: Bs. ${formatearBolivares(tasaActual)} (Aprox.)`;
      }
      if (todosLosProductos.length > 0) {
        filtrarCatalogo();
      }
      actualizarPanelPedido();
    }
  } catch (error) {
    if (indicadorTasa) {
      indicadorTasa.textContent = `Tasa BCV (Ref.): Bs. ${formatearBolivares(tasaActual)} (Aprox.)`;
    }
  }
}

// 3. Arranque del catálogo
async function iniciarCatalogo() {
  actualizarTasaEnSegundoPlano();

  const contenedorProductos = document.getElementById("lista-productos");
  if (!contenedorProductos) return;
  contenedorProductos.innerHTML = `<p class="sin-resultados">Cargando inventario...</p>`;

  try {
    const respuestaCSV = await fetch(URL_CSV);
    if (!respuestaCSV.ok) throw new Error(`HTTP ${respuestaCSV.status}`);

    const textoCSV = await respuestaCSV.text();
    const productosCrudos = parsearCSV(textoCSV);

    todosLosProductos = productosCrudos
      .sort((a, b) => a.prioridad - b.prioridad)
      .map((prod, index) => ({ ...prod, id: index }));

    dibujarProductos(todosLosProductos);
    actualizarPanelPedido();
  } catch (error) {
    contenedorProductos.innerHTML = `
      <div class="sin-resultados">
        <p><strong>No se pudieron cargar los productos.</strong></p>
        <p>Detalle: ${error.message}. Verifica tu conexión a internet o Google Sheets.</p>
      </div>
    `;
  }
}

// 4. Parsear CSV
function parsearCSV(texto) {
  const lineas = texto.trim().split(/\r?\n/);
  const productos = [];

  for (let i = 1; i < lineas.length; i++) {
    const linea = lineas[i].trim();
    if (!linea) continue;

    const columnas = linea.split(/,(?=(?:(?:[^"]*"){2})*[^"]*$)/);
    const limpiar = (valor) => (valor ? valor.replace(/^"|"$/g, "").trim() : "");

    const nombre = limpiar(columnas[0]);
    const categoria = limpiar(columnas[1]) || "General";
    const precio = parseFloat(limpiar(columnas[2])) || 0;
    const prioridad = parseInt(limpiar(columnas[3]), 10) || 3;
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

  contenedorProductos.innerHTML = lista
    .map((prod) => {
      const precioBs = prod.precio * tasaActual;
      const fotoSrc = prod.imagen ? prod.imagen : IMAGEN_RESPALDO;
      const cantidadEnPedido = carritoPedido[prod.nombre] || 0;
      const altSeguro = prod.nombre.replace(/"/g, "&quot;");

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
              <span class="categoria-tag">${prod.categoria}</span>
              ${prod.prioridad === 1 ? '<span class="estado disponible">Destacado</span>' : ""}
            </div>

            <div class="tarjeta-img-box">
              <img 
                src="${fotoSrc}" 
                alt="${altSeguro}" 
                loading="lazy"
                onerror="this.onerror=null; this.src='${IMAGEN_RESPALDO}';"
              >
            </div>

            <h3>${prod.nombre}</h3>
          </div>

          <div class="precio-box">
            <div class="precio-fila-usd">
              <p class="precio">$${prod.precio.toFixed(2)}</p>
              <span class="unidad">Ref. USD</span>
            </div>
            <p class="precio-bs">Aprox. Bs. ${formatearBolivares(precioBs)}</p>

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

  localStorage.setItem("pedidoIdeasConstrucciones", JSON.stringify(carritoPedido));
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
          <span class="pedido-item-nombre">${producto.nombre}</span>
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

    lineasMensaje.push(`• ${cantidad}x ${producto.nombre} — $${subtotalUsd.toFixed(2)}`);
  }

  const totalBs = totalUsd * tasaActual;

  if (carritoBadge) carritoBadge.textContent = totalArticulos;
  if (carritoTotalPill) carritoTotalPill.textContent = `$${totalUsd.toFixed(2)}`;
  if (pedidoContadorBadge) pedidoContadorBadge.textContent = totalArticulos;
  if (pedidoTotalUsd) pedidoTotalUsd.textContent = `$${totalUsd.toFixed(2)}`;
  if (pedidoTotalBs) pedidoTotalBs.textContent = `Bs. ${formatearBolivares(totalBs)}`;

  if (!pedidoItemsContenedor) return;

  if (totalArticulos === 0) {
    pedidoItemsContenedor.innerHTML = `<p class="pedido-vacio">Tu lista de pedido está vacía. Agrega productos del catálogo para cotizarlos.</p>`;
    if (btnVaciarPedido) btnVaciarPedido.classList.add("oculto");
    if (btnEnviarWhatsapp) {
      btnEnviarWhatsapp.href = "#";
      btnEnviarWhatsapp.classList.add("deshabilitado");
    }
    return;
  }

  pedidoItemsContenedor.innerHTML = itemsHtml.join("");
  if (btnVaciarPedido) btnVaciarPedido.classList.remove("oculto");

  const textoWhatsApp = [
    "Hola *Ideas y Construcciones*, me gustaría consultar disponibilidad y cotizar el siguiente pedido:",
    "",
    ...lineasMensaje,
    "",
    `*Total Ref. USD:* $${totalUsd.toFixed(2)}`,
    `*Total Aprox. Bs.:* Bs. ${formatearBolivares(totalBs)} (Tasa BCV: Bs. ${formatearBolivares(tasaActual)})`,
    "",
    "Quedo atento. ¡Gracias!"
  ].join("\n");

  if (btnEnviarWhatsapp) {
    btnEnviarWhatsapp.href = `https://wa.me/${TELEFONO_WHATSAPP}?text=${encodeURIComponent(textoWhatsApp)}`;
    btnEnviarWhatsapp.classList.remove("deshabilitado");
  }
}

// 9. Escuchador global único para todos los clics
document.addEventListener("click", (evento) => {
  // Botón + Agregar / + / −
  const btnCantidad = evento.target.closest("button[data-accion]");
  if (btnCantidad) {
    const id = parseInt(btnCantidad.dataset.id, 10);
    const accion = btnCantidad.dataset.accion;
    if (!isNaN(id)) {
      cambiarCantidadProducto(id, accion === "sumar" ? 1 : -1);
    }
    return;
  }

  // Botón flotante del carrito
  if (evento.target.closest("#btn-carrito-flotante")) {
    abrirPanelPedido();
    return;
  }

  // Cerrar panel (botón X o clic fuera en el fondo oscuro)
  if (evento.target.closest("#btn-cerrar-panel") || evento.target.id === "overlay-pedido") {
    cerrarPanelPedido();
    return;
  }

  // Vaciar toda la lista
  if (evento.target.closest("#btn-vaciar-pedido")) {
    carritoPedido = {};
    localStorage.removeItem("pedidoIdeasConstrucciones");
    filtrarCatalogo();
    actualizarPanelPedido();
  }
});

// 10. Filtrado en tiempo real
function filtrarCatalogo() {
  const inputBuscador = document.getElementById("buscador");
  const selectCategoria = document.getElementById("filtro-categoria");
  const textoBusqueda = inputBuscador ? inputBuscador.value.toLowerCase().trim() : "";
  const categoriaSeleccionada = selectCategoria ? selectCategoria.value : "todas";

  const filtrados = todosLosProductos.filter((prod) => {
    const coincideTexto = prod.nombre.toLowerCase().includes(textoBusqueda);
    const coincideCategoria =
      categoriaSeleccionada === "todas" || prod.categoria === categoriaSeleccionada;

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

// 11. Crea automáticamente el botón del carrito y el panel lateral si no están en index.html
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
}

// Arrancamos la aplicación
asegurarInterfazCarrito();
iniciarCatalogo();