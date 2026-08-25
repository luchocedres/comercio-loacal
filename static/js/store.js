/* =========================================================
   ESTADO GLOBAL
   ========================================================= */
let PRODUCTS = [];
let SETTINGS = {};
let currentCategory = "Todos";
let searchTerm = "";
let sortOrder = "default"; // default | price-asc | price-desc
let categories = ["Todos"];
const CART_STORAGE_KEY = "nitido_cart_v1";
let cart = loadCart();
let lastFocusedEl = null;

const cartKey = (productId, variantId) => `${productId}::${variantId}`;
const formatPrice = (n) => "$" + Number(n).toLocaleString("es-AR");

/* =========================================================
   CARGA INICIAL
   ========================================================= */
async function init() {
  renderSkeleton();
  try {
    const [productsRes, settingsRes] = await Promise.all([
      fetch("/api/products"), fetch("/api/settings"),
    ]);
    PRODUCTS = await productsRes.json();
    SETTINGS = await settingsRes.json();
  } catch (e) {
    document.getElementById("productGrid").innerHTML =
      `<p class="col-span-full text-center text-sm text-muted py-10">No pudimos cargar el catálogo. Recargá la página.</p>`;
    return;
  }

  categories = ["Todos", ...new Set(PRODUCTS.map(p => p.category))];
  applySettingsToUI();
  renderChips();
  renderSidebar();
  renderProducts();
  renderCart();
  setupWhatsAppFloat();
}

function applySettingsToUI() {
  document.getElementById("storeName").textContent = SETTINGS.store_name || "Nítido";
  document.getElementById("deliveryHours").textContent = SETTINGS.delivery_hours || "";
  const minNote = document.getElementById("minOrderNote");
  if (SETTINGS.min_order_amount > 0) {
    minNote.textContent = `Pedido mínimo: ${formatPrice(SETTINGS.min_order_amount)}`;
    minNote.classList.remove("hidden");
  }

  if (SETTINGS.store_logo) {
    document.getElementById("logoWrap").innerHTML = `<img src="${SETTINGS.store_logo}" alt="Logo" class="w-full h-full object-cover">`;
  }

  const photos = [SETTINGS.store_photo_1, SETTINGS.store_photo_2].filter(Boolean);
  const hasAddress = !!(SETTINGS.store_address && SETTINGS.store_address.trim());
  const findUsSection = document.getElementById("findUsSection");

  if (photos.length > 0 || hasAddress) {
    findUsSection.classList.remove("hidden");
  }

  if (photos.length > 0) {
    document.getElementById("storePhotos").innerHTML = photos.map(url => `
      <img src="${url}" alt="Foto del local" class="w-full h-full min-h-[140px] object-cover rounded-2xl border border-primary-light/70">
    `).join("");
  } else {
    document.getElementById("storePhotos").classList.add("hidden");
  }

  if (hasAddress) {
    const mapWrap = document.getElementById("mapWrap");
    mapWrap.classList.remove("hidden");
    document.getElementById("mapFrame").src = `https://maps.google.com/maps?q=${encodeURIComponent(SETTINGS.store_address)}&output=embed`;
    if (photos.length === 0) mapWrap.classList.add("sm:col-span-2");
  }
}

function renderSkeleton() {
  const grid = document.getElementById("productGrid");
  grid.innerHTML = Array.from({ length: 8 }).map(() => `
    <div class="bg-white rounded-2xl border border-primary-light/70 overflow-hidden">
      <div class="h-24 sm:h-28 skeleton"></div>
      <div class="p-3.5 space-y-2">
        <div class="h-2.5 w-1/2 rounded skeleton"></div>
        <div class="h-3.5 w-3/4 rounded skeleton"></div>
        <div class="h-8 w-full rounded skeleton"></div>
        <div class="h-8 w-full rounded skeleton"></div>
      </div>
    </div>
  `).join("");
}

/* =========================================================
   CARRITO — persistencia
   ========================================================= */
function loadCart() {
  try {
    const raw = localStorage.getItem(CART_STORAGE_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch (e) { return {}; }
}
function saveCart() {
  try { localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(cart)); } catch (e) {}
}

function showToast(msg) {
  const toast = document.getElementById("toast");
  toast.textContent = msg;
  toast.classList.remove("hidden");
  requestAnimationFrame(() => toast.classList.remove("opacity-0"));
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => {
    toast.classList.add("opacity-0");
    setTimeout(() => toast.classList.add("hidden"), 300);
  }, 2200);
}

/* =========================================================
   CATEGORÍAS: chips + sidebar
   ========================================================= */
function renderChips() {
  const chipsEl = document.getElementById("categoryChips");
  chipsEl.innerHTML = categories.map(cat => `
    <button data-cat="${cat}" class="chip-btn shrink-0 text-xs font-medium px-3.5 py-1.5 rounded-full border transition
      ${cat === currentCategory ? 'bg-primary text-white border-primary' : 'bg-white text-muted border-primary-light hover:border-primary'}">
      ${cat}
    </button>
  `).join("");
  chipsEl.querySelectorAll(".chip-btn").forEach(btn => {
    btn.addEventListener("click", () => { currentCategory = btn.dataset.cat; renderChips(); renderSidebar(); renderProducts(); });
  });
}

function renderSidebar() {
  const listEl = document.getElementById("sidebarList");
  listEl.innerHTML = categories.map(cat => `
    <button data-cat="${cat}" class="side-btn w-full text-left px-5 py-3 text-sm flex items-center justify-between transition
      ${cat === currentCategory ? 'bg-primary-light text-primary-dark font-semibold' : 'text-ink hover:bg-primary-light/50'}">
      <span>${cat}</span>
      <span class="text-xs text-muted font-mono">${cat === "Todos" ? PRODUCTS.length : PRODUCTS.filter(p => p.category === cat).length}</span>
    </button>
  `).join("");
  listEl.querySelectorAll(".side-btn").forEach(btn => {
    btn.addEventListener("click", () => {
      currentCategory = btn.dataset.cat;
      renderChips(); renderSidebar(); renderProducts();
      closeSidebar();
    });
  });
}

/* =========================================================
   PRODUCTOS: filtro + orden + render
   ========================================================= */
function minPrice(p) { return Math.min(...p.variants.map(v => v.price)); }

function getFilteredProducts() {
  let list = PRODUCTS.filter(p => {
    if (!p.variants || p.variants.length === 0) return false; // producto sin variantes cargadas: no se muestra
    const matchCat = currentCategory === "Todos" || p.category === currentCategory;
    const term = searchTerm.trim().toLowerCase();
    const matchSearch = !term || p.name.toLowerCase().includes(term) || p.category.toLowerCase().includes(term);
    return matchCat && matchSearch;
  });
  if (sortOrder === "price-asc") list = [...list].sort((a, b) => minPrice(a) - minPrice(b));
  if (sortOrder === "price-desc") list = [...list].sort((a, b) => minPrice(b) - minPrice(a));
  return list;
}

function bulkAmountToLabel(amount, unit) {
  const rounded = Math.round(amount * 100) / 100;
  const text = rounded % 1 === 0 ? rounded.toFixed(0) : rounded.toFixed(2).replace(/0+$/, "").replace(/\.$/, "");
  return `${text} ${unit}${rounded === 1 ? "" : (unit.endsWith("o") || unit.endsWith("a") ? "s" : "")}`;
}

function renderProducts() {
  const grid = document.getElementById("productGrid");
  const list = getFilteredProducts();
  document.getElementById("resultsTitle").textContent = currentCategory === "Todos" ? "Todos los productos" : currentCategory;
  document.getElementById("resultsCount").textContent = `${list.length} producto${list.length !== 1 ? "s" : ""}`;

  const noResultsEl = document.getElementById("noResults");
  if (list.length === 0) {
    noResultsEl.classList.remove("hidden");
    noResultsEl.classList.add("flex");
    document.getElementById("noResultsChips").innerHTML = categories.filter(c => c !== "Todos").map(cat => `
      <button class="suggest-chip text-xs font-medium px-3.5 py-1.5 rounded-full border border-primary-light bg-white hover:border-primary text-ink transition" data-cat="${cat}">${cat}</button>
    `).join("");
    document.querySelectorAll(".suggest-chip").forEach(btn => {
      btn.addEventListener("click", () => {
        searchTerm = "";
        document.getElementById("searchInput").value = "";
        currentCategory = btn.dataset.cat;
        renderChips(); renderSidebar(); renderProducts();
      });
    });
    grid.innerHTML = "";
    return;
  }
  noResultsEl.classList.add("hidden");
  noResultsEl.classList.remove("flex");

  grid.innerHTML = list.map(p => {
    const mediaBlock = `
      <div class="card-media h-24 sm:h-28 bg-primary-light/50 flex items-center justify-center text-4xl sm:text-5xl">
        ${p.image ? `<img src="${p.image}" alt="${p.name}" loading="lazy" onerror="this.style.display='none'; this.nextElementSibling.style.display='flex';">` : ""}
        <span class="absolute inset-0 items-center justify-center text-4xl sm:text-5xl" style="display:${p.image ? 'none' : 'flex'};">${p.emoji}</span>
      </div>`;

    if (p.is_bulk) {
      const unitVariant = p.variants[0];
      const unitPrice = unitVariant ? unitVariant.price : 0;
      const hasStock = unitVariant ? unitVariant.stock : false;
      const totalNow = Math.round(unitPrice * p.bulk_min);
      return `
      <div class="tag-card bg-white rounded-2xl border border-primary-light/70 shadow-sm hover:shadow-lg hover:-translate-y-0.5 transition-all flex flex-col overflow-hidden">
        ${mediaBlock}
        <div class="p-3.5 flex flex-col gap-2.5 flex-1">
          <div>
            <p class="text-[10px] font-mono uppercase tracking-wide text-muted">${p.category}</p>
            <h3 class="font-display font-600 text-sm text-ink leading-snug">${p.name}</h3>
            <p class="text-[10px] text-muted mt-0.5">${formatPrice(unitPrice)} por ${p.bulk_unit}</p>
          </div>

          <div>
            <label class="text-[10px] text-muted block mb-1" for="amt-${p.id}">Cantidad (${p.bulk_unit}s)</label>
            <input id="amt-${p.id}" type="number" class="bulk-amount w-full border border-primary-light rounded-lg px-2.5 py-2 text-xs outline-none focus:border-primary" data-product="${p.id}"
              value="${p.bulk_min}" min="${p.bulk_min}" step="${p.bulk_step}" ${hasStock ? "" : "disabled"}>
            ${!hasStock ? '<p class="text-[10px] mt-1 font-medium text-accent-dark">⚠️ Sin stock por el momento</p>' : ""}
          </div>

          <div class="flex items-center justify-between mt-auto pt-1">
            <span class="bulk-total-display font-mono font-bold text-primary-dark text-base" data-product="${p.id}">${formatPrice(totalNow)}</span>
          </div>

          <button class="bulk-add-btn w-full text-white text-xs font-semibold rounded-lg py-2.5 transition ${hasStock ? 'bg-primary hover:bg-primary-dark' : 'bg-muted cursor-not-allowed'}" data-product="${p.id}" ${hasStock ? "" : "disabled"}>
            ${hasStock ? "Agregar al carrito" : "Sin stock"}
          </button>
          ${SETTINGS.bulk_note ? `<p class="text-[10px] text-muted leading-snug">${SETTINGS.bulk_note}</p>` : ""}
        </div>
      </div>`;
    }

    const firstAvailable = p.variants.find(v => v.stock) || p.variants[0];
    return `
    <div class="tag-card bg-white rounded-2xl border border-primary-light/70 shadow-sm hover:shadow-lg hover:-translate-y-0.5 transition-all flex flex-col overflow-hidden">
      ${mediaBlock}
      <div class="p-3.5 flex flex-col gap-2.5 flex-1">
        <div>
          <p class="text-[10px] font-mono uppercase tracking-wide text-muted">${p.category}</p>
          <h3 class="font-display font-600 text-sm text-ink leading-snug">${p.name}</h3>
        </div>

        <div>
          <label class="sr-only" for="sel-${p.id}">Variante de ${p.name}</label>
          <select id="sel-${p.id}" class="variant-select w-full border border-primary-light rounded-lg px-2.5 py-2 text-xs outline-none focus:border-primary appearance-none cursor-pointer" data-product="${p.id}">
            ${p.variants.map(v => `<option value="${v.id}" ${v.id === firstAvailable.id ? "selected" : ""}>${v.label}${!v.stock ? " (sin stock)" : ""}</option>`).join("")}
          </select>
          <p class="stock-badge text-[10px] mt-1 font-medium ${firstAvailable.stock ? 'hidden' : ''} text-accent-dark">⚠️ Variante sin stock por el momento</p>
        </div>

        <div class="flex items-center justify-between mt-auto pt-1">
          <span class="price-display font-mono font-bold text-primary-dark text-base">${formatPrice(firstAvailable.price)}</span>
          <div class="qty-wrap flex items-center border border-primary-light rounded-lg overflow-hidden">
            <button aria-label="Restar cantidad" class="qty-minus w-7 h-7 text-primary-dark hover:bg-primary-light transition text-sm font-bold" data-product="${p.id}">−</button>
            <span class="qty-display w-6 text-center text-xs font-mono" data-product="${p.id}">1</span>
            <button aria-label="Sumar cantidad" class="qty-plus w-7 h-7 text-primary-dark hover:bg-primary-light transition text-sm font-bold" data-product="${p.id}">+</button>
          </div>
        </div>

        <button class="add-btn w-full text-white text-xs font-semibold rounded-lg py-2.5 transition ${firstAvailable.stock ? 'bg-primary hover:bg-primary-dark' : 'bg-muted cursor-not-allowed'}" data-product="${p.id}" ${firstAvailable.stock ? "" : "disabled"}>
          ${firstAvailable.stock ? "Agregar al carrito" : "Sin stock"}
        </button>
      </div>
    </div>
  `;
  }).join("");

  attachProductCardEvents();
}

function attachProductCardEvents() {
  document.querySelectorAll(".variant-select").forEach(sel => {
    sel.addEventListener("change", () => {
      const product = PRODUCTS.find(p => p.id === sel.dataset.product);
      const variant = product.variants.find(v => v.id === sel.value);
      const card = sel.closest(".tag-card");
      card.querySelector(".price-display").textContent = formatPrice(variant.price);
      card.querySelector(".stock-badge").classList.toggle("hidden", variant.stock);

      const addBtn = card.querySelector(".add-btn");
      addBtn.disabled = !variant.stock;
      addBtn.textContent = variant.stock ? "Agregar al carrito" : "Sin stock";
      addBtn.classList.toggle("bg-primary", variant.stock);
      addBtn.classList.toggle("hover:bg-primary-dark", variant.stock);
      addBtn.classList.toggle("bg-muted", !variant.stock);
      addBtn.classList.toggle("cursor-not-allowed", !variant.stock);
    });
  });

  document.querySelectorAll(".qty-minus").forEach(btn => {
    btn.addEventListener("click", () => {
      const disp = document.querySelector(`.qty-display[data-product="${btn.dataset.product}"]`);
      disp.textContent = Math.max(1, parseInt(disp.textContent) - 1);
    });
  });
  document.querySelectorAll(".qty-plus").forEach(btn => {
    btn.addEventListener("click", () => {
      const disp = document.querySelector(`.qty-display[data-product="${btn.dataset.product}"]`);
      disp.textContent = Math.min(99, parseInt(disp.textContent) + 1);
    });
  });

  document.querySelectorAll(".add-btn").forEach(btn => {
    btn.addEventListener("click", () => {
      if (btn.disabled) return;
      const product = PRODUCTS.find(p => p.id === btn.dataset.product);
      const card = btn.closest(".tag-card");
      const variant = product.variants.find(v => v.id === card.querySelector(".variant-select").value);
      if (!variant.stock) return;
      const qty = parseInt(card.querySelector(".qty-display").textContent);
      addToCart(product, variant, qty);
      showToast(`Agregaste ${qty}x ${product.name}`);

      btn.classList.add("pop");
      const original = "Agregar al carrito";
      btn.textContent = "✓ Agregado";
      setTimeout(() => { btn.classList.remove("pop"); btn.textContent = original; }, 900);
    });
  });

  // Productos a granel: recalcular precio en vivo al cambiar la cantidad
  document.querySelectorAll(".bulk-amount").forEach(input => {
    input.addEventListener("input", () => {
      const product = PRODUCTS.find(p => p.id === input.dataset.product);
      const unitVariant = product.variants[0];
      let amount = parseFloat(input.value);
      const display = document.querySelector(`.bulk-total-display[data-product="${product.id}"]`);
      const addBtn = document.querySelector(`.bulk-add-btn[data-product="${product.id}"]`);
      if (isNaN(amount) || amount < product.bulk_min) {
        display.textContent = "—";
        addBtn.disabled = true;
        addBtn.classList.add("cursor-not-allowed", "bg-muted");
        addBtn.classList.remove("bg-primary", "hover:bg-primary-dark");
        return;
      }
      display.textContent = formatPrice(Math.round(unitVariant.price * amount));
      if (unitVariant.stock) {
        addBtn.disabled = false;
        addBtn.classList.remove("cursor-not-allowed", "bg-muted");
        addBtn.classList.add("bg-primary", "hover:bg-primary-dark");
      }
    });
  });

  document.querySelectorAll(".bulk-add-btn").forEach(btn => {
    btn.addEventListener("click", () => {
      if (btn.disabled) return;
      const product = PRODUCTS.find(p => p.id === btn.dataset.product);
      const unitVariant = product.variants[0];
      if (!unitVariant.stock) return;
      const input = document.querySelector(`.bulk-amount[data-product="${product.id}"]`);
      const amount = parseFloat(input.value);
      if (isNaN(amount) || amount < product.bulk_min) return;

      const amountKey = String(amount).replace(".", "_");
      const label = bulkAmountToLabel(amount, product.bulk_unit);
      const price = Math.round(unitVariant.price * amount);
      addToCart(product, { id: `bulk-${amountKey}`, label, price, stock: true }, 1);
      showToast(`Agregaste ${label} de ${product.name}`);

      btn.classList.add("pop");
      const original = "Agregar al carrito";
      btn.textContent = "✓ Agregado";
      setTimeout(() => { btn.classList.remove("pop"); btn.textContent = original; }, 900);
    });
  });
}

/* =========================================================
   CARRITO
   ========================================================= */
function addToCart(product, variant, qty) {
  const key = cartKey(product.id, variant.id);
  if (cart[key]) {
    cart[key].qty += qty;
  } else {
    cart[key] = {
      productId: product.id, productName: product.name, emoji: product.emoji,
      variantId: variant.id, variantLabel: variant.label, price: variant.price, qty,
    };
  }
  saveCart();
  renderCart();
  openCart();
}

function changeCartQty(key, delta) {
  if (!cart[key]) return;
  cart[key].qty += delta;
  if (cart[key].qty <= 0) delete cart[key];
  saveCart();
  renderCart();
}
function removeCartItem(key) { delete cart[key]; saveCart(); renderCart(); }

function getCartSubtotal() {
  return Object.values(cart).reduce((sum, item) => sum + item.price * item.qty, 0);
}
function getShippingCost() {
  const subtotal = getCartSubtotal();
  if (subtotal === 0) return 0;
  const freeFrom = SETTINGS.free_shipping_from;
  if (freeFrom !== null && freeFrom !== undefined && subtotal >= freeFrom) return 0;
  return SETTINGS.shipping_cost || 0;
}
function getCartTotal() { return getCartSubtotal() + getShippingCost(); }
function getCartCount() { return Object.values(cart).reduce((sum, item) => sum + item.qty, 0); }

function renderCrossSell(excludeIds) {
  const wrap = document.getElementById("crossSell");
  if (!wrap) return;
  const options = PRODUCTS.filter(p => !excludeIds.includes(p.id) && !p.is_bulk && p.variants.some(v => v.stock));
  if (options.length === 0) { wrap.innerHTML = ""; return; }
  const picks = options.sort(() => 0.5 - Math.random()).slice(0, 2);
  wrap.innerHTML = `
    <p class="text-xs font-medium text-muted mb-2">Sumá algo más</p>
    <div class="flex gap-2">
      ${picks.map(p => {
        const v = p.variants.find(vv => vv.stock);
        return `
        <button class="cross-add flex-1 bg-white border border-primary-light rounded-xl p-2.5 text-left hover:border-primary transition" data-product="${p.id}" data-variant="${v.id}">
          <p class="text-xl mb-1">${p.emoji}</p>
          <p class="text-[11px] font-medium text-ink leading-snug line-clamp-2">${p.name}</p>
          <p class="text-[11px] font-mono text-primary-dark mt-1">${formatPrice(v.price)}</p>
        </button>`;
      }).join("")}
    </div>
  `;
  wrap.querySelectorAll(".cross-add").forEach(btn => {
    btn.addEventListener("click", () => {
      const product = PRODUCTS.find(p => p.id === btn.dataset.product);
      const variant = product.variants.find(v => v.id === btn.dataset.variant);
      addToCart(product, variant, 1);
      showToast(`Agregaste ${product.name}`);
    });
  });
}

function renderCart() {
  const items = Object.entries(cart);
  const cartItemsEl = document.getElementById("cartItems");
  const emptyEl = document.getElementById("cartEmpty");
  const footerEl = document.getElementById("cartFooter");
  const badge = document.getElementById("cartBadge");

  const count = getCartCount();
  badge.textContent = count;
  badge.classList.toggle("hidden", count === 0);

  if (items.length === 0) {
    emptyEl.classList.remove("hidden");
    cartItemsEl.classList.add("hidden");
    footerEl.classList.add("hidden");
    return;
  }

  emptyEl.classList.add("hidden");
  cartItemsEl.classList.remove("hidden");
  footerEl.classList.remove("hidden");

  cartItemsEl.innerHTML = items.map(([key, item]) => `
    <div class="flex gap-3 bg-primary-light/30 rounded-xl p-3">
      <div class="w-11 h-11 rounded-lg bg-white flex items-center justify-center text-xl shrink-0">${item.emoji}</div>
      <div class="flex-1 min-w-0">
        <p class="text-sm font-medium text-ink truncate">${item.productName}</p>
        <p class="text-xs text-muted truncate">${item.variantLabel}</p>
        <div class="flex items-center justify-between mt-1.5">
          <div class="flex items-center border border-primary-light bg-white rounded-lg overflow-hidden">
            <button aria-label="Restar" class="cart-minus w-6 h-6 text-primary-dark hover:bg-primary-light text-xs font-bold" data-key="${key}">−</button>
            <span class="w-6 text-center text-xs font-mono">${item.qty}</span>
            <button aria-label="Sumar" class="cart-plus w-6 h-6 text-primary-dark hover:bg-primary-light text-xs font-bold" data-key="${key}">+</button>
          </div>
          <span class="font-mono text-xs font-semibold text-primary-dark">${formatPrice(item.price * item.qty)}</span>
        </div>
      </div>
      <button aria-label="Quitar producto" class="cart-remove text-muted hover:text-accent transition shrink-0" data-key="${key}">
        <svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M6 18L18 6M6 6l12 12"/></svg>
      </button>
    </div>
  `).join("") + `<div id="crossSell" class="pt-1"></div>`;

  renderCrossSell(items.map(([, item]) => item.productId));

  const subtotal = getCartSubtotal();
  const shipping = getShippingCost();
  document.getElementById("cartSubtotal").textContent = formatPrice(subtotal);
  document.getElementById("cartShipping").textContent = shipping === 0 ? "Gratis" : formatPrice(shipping);
  document.getElementById("shippingLabel").textContent = shipping === 0 && SETTINGS.free_shipping_from ? "Envío (¡felicitaciones!)" : "Envío";
  document.getElementById("cartTotal").textContent = formatPrice(getCartTotal());

  const minOrder = SETTINGS.min_order_amount || 0;
  const checkoutBtn = document.getElementById("btnCheckout");
  const minWarning = document.getElementById("minOrderWarning");
  if (subtotal < minOrder) {
    checkoutBtn.disabled = true;
    checkoutBtn.classList.add("opacity-50", "cursor-not-allowed");
    minWarning.textContent = `Te faltan ${formatPrice(minOrder - subtotal)} para llegar al pedido mínimo (${formatPrice(minOrder)}).`;
    minWarning.classList.remove("hidden");
  } else {
    checkoutBtn.disabled = false;
    checkoutBtn.classList.remove("opacity-50", "cursor-not-allowed");
    minWarning.classList.add("hidden");
  }

  cartItemsEl.querySelectorAll(".cart-minus").forEach(b => b.addEventListener("click", () => changeCartQty(b.dataset.key, -1)));
  cartItemsEl.querySelectorAll(".cart-plus").forEach(b => b.addEventListener("click", () => changeCartQty(b.dataset.key, 1)));
  cartItemsEl.querySelectorAll(".cart-remove").forEach(b => b.addEventListener("click", () => removeCartItem(b.dataset.key)));
}

/* =========================================================
   DRAWERS / MODAL — con soporte de teclado (Escape) y foco
   ========================================================= */
function openDrawer(drawerEl, overlayEl, hiddenClass) {
  lastFocusedEl = document.activeElement;
  overlayEl.classList.remove("hidden");
  drawerEl.setAttribute("aria-hidden", "false");
  requestAnimationFrame(() => {
    overlayEl.classList.remove("opacity-0");
    drawerEl.classList.remove(hiddenClass);
    const focusable = drawerEl.querySelector("input, button, select, textarea");
    if (focusable) focusable.focus();
  });
}
function closeDrawer(drawerEl, overlayEl, hiddenClass) {
  overlayEl.classList.add("opacity-0");
  drawerEl.classList.add(hiddenClass);
  drawerEl.setAttribute("aria-hidden", "true");
  setTimeout(() => overlayEl.classList.add("hidden"), 300);
  if (lastFocusedEl) lastFocusedEl.focus();
}

const sidebarEl = document.getElementById("sidebar");
const sidebarOverlay = document.getElementById("sidebarOverlay");
const openSidebar = () => openDrawer(sidebarEl, sidebarOverlay, "drawer-hidden-left");
const closeSidebar = () => closeDrawer(sidebarEl, sidebarOverlay, "drawer-hidden-left");

const cartEl = document.getElementById("cartDrawer");
const cartOverlay = document.getElementById("cartOverlay");
const openCart = () => openDrawer(cartEl, cartOverlay, "drawer-hidden-right");
const closeCart = () => closeDrawer(cartEl, cartOverlay, "drawer-hidden-right");

document.getElementById("btnSidebar").addEventListener("click", openSidebar);
document.getElementById("btnCloseSidebar").addEventListener("click", closeSidebar);
sidebarOverlay.addEventListener("click", closeSidebar);

document.getElementById("btnCart").addEventListener("click", openCart);
document.getElementById("btnCloseCart").addEventListener("click", closeCart);
cartOverlay.addEventListener("click", closeCart);

const checkoutOverlay = document.getElementById("checkoutOverlay");
const checkoutModal = document.getElementById("checkoutModal");

function openCheckout() {
  if (getCartCount() === 0) return;
  lastFocusedEl = document.activeElement;
  document.getElementById("checkoutForm").classList.remove("hidden");
  document.getElementById("checkoutSuccess").classList.add("hidden");
  document.getElementById("checkoutSuccess").classList.remove("flex");
  renderCheckoutSummary();
  closeCart();
  checkoutOverlay.classList.remove("hidden");
  requestAnimationFrame(() => {
    checkoutOverlay.classList.remove("opacity-0");
    checkoutModal.classList.remove("translate-y-full", "sm:translate-y-4", "sm:opacity-0");
    document.querySelector('#checkoutForm input[name="nombre"]').focus();
  });
}
function closeCheckout() {
  checkoutOverlay.classList.add("opacity-0");
  checkoutModal.classList.add("translate-y-full", "sm:translate-y-4", "sm:opacity-0");
  setTimeout(() => checkoutOverlay.classList.add("hidden"), 300);
  if (lastFocusedEl) lastFocusedEl.focus();
}

document.getElementById("btnCheckout").addEventListener("click", openCheckout);
document.getElementById("btnCloseCheckout").addEventListener("click", closeCheckout);
checkoutOverlay.addEventListener("click", (e) => { if (e.target === checkoutOverlay) closeCheckout(); });

document.addEventListener("keydown", (e) => {
  if (e.key !== "Escape") return;
  if (!checkoutOverlay.classList.contains("hidden")) closeCheckout();
  else if (!cartOverlay.classList.contains("hidden")) closeCart();
  else if (!sidebarOverlay.classList.contains("hidden")) closeSidebar();
});

function renderCheckoutSummary() {
  const items = Object.values(cart);
  document.getElementById("checkoutSummary").innerHTML = items.map(item => `
    <div class="flex justify-between gap-2">
      <span class="truncate">${item.qty}x ${item.productName} (${item.variantLabel})</span>
      <span class="shrink-0">${formatPrice(item.price * item.qty)}</span>
    </div>
  `).join("");
  const shipping = getShippingCost();
  document.getElementById("checkoutSubtotal").textContent = formatPrice(getCartSubtotal());
  document.getElementById("checkoutShipping").textContent = shipping === 0 ? "Gratis" : formatPrice(shipping);
  document.getElementById("checkoutShippingLabel").textContent = shipping === 0 && SETTINGS.free_shipping_from ? "Envío (¡felicitaciones!)" : "Envío";
  document.getElementById("checkoutTotal").textContent = formatPrice(getCartTotal());

  const mpOption = document.getElementById("payMercadoPago");
  mpOption.classList.toggle("hidden", !SETTINGS.mp_enabled);
}

/* =========================================================
   BÚSQUEDA + ORDEN
   ========================================================= */
document.getElementById("searchInput").addEventListener("input", (e) => {
  searchTerm = e.target.value;
  renderProducts();
});
document.getElementById("sortSelect").addEventListener("change", (e) => {
  sortOrder = e.target.value;
  renderProducts();
});

/* =========================================================
   TELÉFONO — validación
   ========================================================= */
const telefonoInput = document.querySelector('#checkoutForm input[name="telefono"]');
const telefonoError = document.getElementById("telefonoError");
function validatePhone(value) {
  const digits = value.replace(/\s+/g, "");
  return /^\d{8,15}$/.test(digits);
}
telefonoInput.addEventListener("input", () => {
  telefonoInput.value = telefonoInput.value.replace(/[^\d\s]/g, "");
});

/* =========================================================
   ENVÍO DEL PEDIDO — guarda en backend + WhatsApp + Mercado Pago
   ========================================================= */
document.getElementById("checkoutForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const form = e.target;

  if (!validatePhone(form.telefono.value)) {
    telefonoError.classList.remove("hidden");
    telefonoInput.classList.add("border-accent");
    telefonoInput.focus();
    return;
  }
  telefonoError.classList.add("hidden");
  telefonoInput.classList.remove("border-accent");

  const submitBtn = form.querySelector('button[type="submit"]');
  const originalLabel = submitBtn.innerHTML;
  submitBtn.disabled = true;
  submitBtn.textContent = "Enviando pedido…";

  const payload = {
    nombre: form.nombre.value.trim(),
    apellido: form.apellido.value.trim(),
    direccion: form.direccion.value.trim(),
    barrio: form.barrio.value.trim(),
    telefono: form.telefono.value.replace(/\s+/g, ""),
    metodo_pago: form.pago.value,
    notas: form.notas.value.trim(),
    items: Object.values(cart).map(i => ({
      productName: i.productName, variantLabel: i.variantLabel, price: i.price, qty: i.qty,
    })),
  };

  let result;
  try {
    const res = await fetch("/api/orders", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    result = await res.json();
    if (!res.ok) throw new Error(result.error || "Error al crear el pedido");
  } catch (err) {
    submitBtn.disabled = false;
    submitBtn.innerHTML = originalLabel;
    showToast(err.message || "No pudimos enviar el pedido. Probá de nuevo.");
    return;
  }

  submitBtn.disabled = false;
  submitBtn.innerHTML = originalLabel;

  // Mercado Pago: abrimos el checkout si corresponde
  if (result.mp_checkout_url) {
    const mpWin = window.open(result.mp_checkout_url, "_blank");
    if (!mpWin || mpWin.closed) {
      showManualLink(result.mp_checkout_url, "Abrir Mercado Pago");
    }
  }

  // WhatsApp: siempre enviamos el resumen para que el negocio confirme
  const waWin = window.open(result.whatsapp_url, "_blank");
  if (!waWin || waWin.closed || typeof waWin.closed === "undefined") {
    showManualLink(result.whatsapp_url, "Abrir WhatsApp");
  }

  form.classList.add("hidden");
  const successEl = document.getElementById("checkoutSuccess");
  successEl.classList.remove("hidden");
  successEl.classList.add("flex");
});

function showManualLink(url, label) {
  const box = document.getElementById("popupFallback");
  box.innerHTML = `<a href="${url}" target="_blank" class="text-xs underline text-primary-dark">Tu navegador bloqueó la ventana. Tocá acá para ${label}.</a>`;
  box.classList.remove("hidden");
}

document.getElementById("btnBackToShop").addEventListener("click", () => {
  cart = {};
  saveCart();
  renderCart();
  closeCheckout();
  document.getElementById("checkoutForm").reset();
  document.getElementById("popupFallback").classList.add("hidden");
});

/* =========================================================
   BOTÓN FLOTANTE DE WHATSAPP (consultas generales)
   ========================================================= */
function setupWhatsAppFloat() {
  const btn = document.getElementById("waFloat");
  if (!btn) return;
  btn.addEventListener("click", () => {
    const msg = encodeURIComponent(`Hola! Quería hacer una consulta sobre productos de ${SETTINGS.store_name || "la tienda"}.`);
    window.open(`https://wa.me/${SETTINGS.whatsapp_number}?text=${msg}`, "_blank");
  });
}

init();
