// 1. Configuración de fuentes de datos
const URL_CSV = "https://docs.google.com/spreadsheets/d/e/2PACX-1vQXVmccx3csnF8u020PbM6joUzE7cSUInLA5DkVq4AXn_rrJXz32NyE6jv15_ky9saHVOHHJACV4MJQ/pub?gid=0&single=true&output=csv";

// Tasa fija de última instancia (actualízala periódicamente al valor BCV actual)
const TASA_RESPALDO = 52.50;

// Imagen de respaldo cuando un producto no tiene enlace de foto o falla
const IMAGEN_RESPALDO = "img/logo.png";

// Referencias a los elementos del HTML (DOM)
const contenedorProductos = document.getElementById("lista-productos");
const inputBuscador = document.getElementById("buscador");
const selectCategoria = document.getElementById("filtro-categoria");
const indicadorTasa = document.getElementById("indicador-tasa");

// Estado global: arrancamos de inmediato con la última tasa guardada en caché
let todosLosProductos = [];
let tasaActual = parseFloat(localStorage.getItem("ultimaTasaBCV")) || TASA_RESPALDO;

// Formateo regional de bolívares (ej. 1.245,50)
function formatearBolivares(monto) {
  return monto.toLocaleString("es-VE", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  });
}

// Helper: fetch rápido con corte automático a los 2.5 segundos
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

// 2. Consulta APIs en paralelo (la primera que responda gana) sin frenar la página
async function actualizarTasaEnSegundoPlano() {
  // Mostramos de inmediato la tasa en caché para que no diga "Cargando..."
  indicadorTasa.textContent = `Tasa BCV: Bs. ${formatearBolivares(tasaActual)} (Aprox.)`;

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
    // Promise.any toma la respuesta más rápida que tenga éxito
    const tasaNueva = await Promise.any(consultas);

    if (tasaNueva > 0) {
      tasaActual = tasaNueva;
      localStorage.setItem("ultimaTasaBCV", tasaActual.toString());
      indicadorTasa.textContent = `Tasa BCV: Bs. ${formatearBolivares(tasaActual)} (Aprox.)`;
      // Si los productos ya estaban dibujados, actualizamos sus precios en Bs. al vuelo
      if (todosLosProductos.length > 0) {
        filtrarCatalogo();
      }
    }
  } catch (error) {
    console.warn("APIs lentas o sin respuesta, manteniendo tasa local:", tasaActual);
    indicadorTasa.textContent = `Tasa BCV (Ref.): Bs. ${formatearBolivares(tasaActual)} (Aprox.)`;
  }
}

// 3. Arranque inmediato: dispara tasa en segundo plano y carga productos directo
async function iniciarCatalogo() {
  // Lanzamos la actualización de tasa sin bloquear con "await"
  actualizarTasaEnSegundoPlano();

  contenedorProductos.innerHTML = `<p class="sin-resultados">Cargando inventario...</p>`;

  try {
    const respuestaCSV = await fetch(URL_CSV);
    if (!respuestaCSV.ok) {
      throw new Error("No se pudo conectar con Google Sheets");
    }

    const textoCSV = await respuestaCSV.text();
    const productosCrudos = parsearCSV(textoCSV);

    todosLosProductos = productosCrudos.sort((a, b) => a.prioridad - b.prioridad);
    dibujarProductos(todosLosProductos);
  } catch (error) {
    console.error("Error cargando catálogo:", error);
    contenedorProductos.innerHTML = `
      <div class="sin-resultados">
        <p><strong>No se pudieron cargar los productos.</strong></p>
        <p>Verifica tu conexión a internet o el enlace CSV de Google Sheets.</p>
      </div>
    `;
  }
}

// 4. Convierte el texto plano del CSV en objetos JS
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

// 5. Dibuja las tarjetas en el grid con imagen de respaldo llena, USD y Bs.
function dibujarProductos(lista) {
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
                alt="${prod.nombre}" 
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
          </div>
        </article>
      `;
    })
    .join("");
}

// 6. Filtrado en tiempo real (Buscador + Categoría)
function filtrarCatalogo() {
  const textoBusqueda = inputBuscador.value.toLowerCase().trim();
  const categoriaSeleccionada = selectCategoria.value;

  const filtrados = todosLosProductos.filter((prod) => {
    const coincideTexto = prod.nombre.toLowerCase().includes(textoBusqueda);
    const coincideCategoria =
      categoriaSeleccionada === "todas" || prod.categoria === categoriaSeleccionada;

    return coincideTexto && coincideCategoria;
  });

  dibujarProductos(filtrados);
}

// Escuchamos los eventos del usuario
inputBuscador.addEventListener("input", filtrarCatalogo);
selectCategoria.addEventListener("change", filtrarCatalogo);

// Arrancamos la aplicación
iniciarCatalogo();