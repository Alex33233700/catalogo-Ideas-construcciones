// base de datos desde Google Sheets
const URL_CSV = "https://docs.google.com/spreadsheets/d/e/2PACX-1vQXVmccx3csnF8u020PbM6joUzE7cSUInLA5DkVq4AXn_rrJXz32NyE6jv15_ky9saHVOHHJACV4MJQ/pub?gid=0&single=true&output=csv";

// Referencias a los elementos del HTML (DOM)
const contenedorProductos = document.getElementById("lista-productos");
const inputBuscador = document.getElementById("buscador");
const selectCategoria = document.getElementById("filtro-categoria");

// Estado global en memoria para no volver a descargar el CSV al filtrar
let todosLosProductos = [];

// Función principal que arranca al cargar la página
async function iniciarCatalogo() {
  contenedorProductos.innerHTML = `<p class="sin-resultados">Cargando productos desde el inventario...</p>`;

  try {
    const respuesta = await fetch(URL_CSV);
    if (!respuesta.ok) {
      throw new Error("No se pudo conectar con Google Sheets");
    }

    const textoCSV = await respuesta.text();
    const productosCrudos = parsearCSV(textoCSV);

    // Ordenamos por prioridad ascendente (1 primero, luego 2, luego 3)
    todosLosProductos = productosCrudos.sort((a, b) => a.prioridad - b.prioridad);

    dibujarProductos(todosLosProductos);
  } catch (error) {
    console.error("Error cargando catálogo:", error);
    contenedorProductos.innerHTML = `
      <div class="sin-resultados">
        <p><strong>No se pudieron cargar los productos.</strong></p>
        <p>Verifica que el enlace CSV de Google Sheets esté publicado y bien pegado.</p>
      </div>
    `;
  }
}

// Convierte el texto plano del CSV en un arreglo de objetos JS
function parsearCSV(texto) {
  // Dividimos por saltos de línea (soporta Windows \r\n y Linux \n)
  const lineas = texto.trim().split(/\r?\n/);
  const productos = [];

  // Empezamos en i = 1 para saltar la fila 0 (los encabezados)
  for (let i = 1; i < lineas.length; i++) {
    const linea = lineas[i].trim();
    if (!linea) continue;

    // Expresión regular para separar por comas respetando textos entre comillas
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

// Dibuja las tarjetas en el grid 
function dibujarProductos(lista) {
  if (lista.length === 0) {
    contenedorProductos.innerHTML = `
      <div class="sin-resultados">
        <p>No encontramos productos que coincidan con tu búsqueda.</p>
      </div>
    `;
    return;
  }

  // Imagen de respaldo por si algún enlace de foto falla o está vacío
  const imagenRespaldo = "img/logo.png";

  contenedorProductos.innerHTML = lista
    .map((prod) => {
      const fotoSrc = prod.imagen ? prod.imagen : imagenRespaldo;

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
                onerror="this.onerror=null; this.src='${imagenRespaldo}';"
              >
            </div>

            <h3>${prod.nombre}</h3>
          </div>

          <div class="precio-box">
            <p class="precio">$${prod.precio.toFixed(2)}</p>
            <span class="unidad">Ref. USD</span>
          </div>
        </article>
      `;
    })
    .join("");
}

// 5. Lógica de filtrado en tiempo real (Buscador + Categoría)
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