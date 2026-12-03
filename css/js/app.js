let productos = [];

const contenedor = document.getElementById("lista-productos");
const buscador = document.getElementById("buscador");
const filtroCategoria = document.getElementById("filtro-categoria");

async function cargarProductos() {
  const respuesta = await fetch("data/productos.json");
  productos = await respuesta.json();
  mostrarProductos(productos);
}

function mostrarProductos(lista) {
  contenedor.innerHTML = "";

  lista.forEach(prod => {
    const estado = prod.disponible ? "Disponible" : "Agotado";
    const tarjeta = document.createElement("article");
    tarjeta.className = "tarjeta";
    tarjeta.innerHTML = `
      <small>${prod.categoria}</small>
      <h3>${prod.nombre}</h3>
      <p class="precio">$${prod.precio.toFixed(2)} <small>/ ${prod.unidad}</small></p>
      <span>Estado: <strong>${estado}</strong></span>
    `;
    contenedor.appendChild(tarjeta);
  });
}

function filtrar() {
  const texto = buscador.value.toLowerCase();
  const categoria = filtroCategoria.value;

  const filtrados = productos.filter(prod => {
    const coincideTexto = prod.nombre.toLowerCase().includes(texto);
    const coincideCategoria = categoria === "todas" || prod.categoria === categoria;
    return coincideTexto && coincideCategoria;
  });

  mostrarProductos(filtrados);
}

buscador.addEventListener("input", filtrar);
filtroCategoria.addEventListener("change", filtrar);

cargarProductos();