import os
import re
import uuid
from functools import wraps

from dotenv import load_dotenv
from flask import (
    Flask, render_template, request, redirect, url_for,
    session, jsonify, flash, send_from_directory
)
from werkzeug.utils import secure_filename
from werkzeug.security import generate_password_hash, check_password_hash

from extensions import db
from models import Product, Variant, Order, OrderItem, Setting, DEFAULT_SETTINGS

load_dotenv()

BASE_DIR = os.path.dirname(os.path.abspath(__file__))

# DATA_DIR apunta a donde viven la base de datos y las imágenes subidas.
# En local, por defecto es la propia carpeta del proyecto.
# En Render, se configura como el punto de montaje de un disco persistente
# (ver render.yaml) para que los productos, pedidos e imágenes sobrevivan
# a los reinicios y redeploys del servidor.
DATA_DIR = os.environ.get("DATA_DIR", BASE_DIR)
os.makedirs(DATA_DIR, exist_ok=True)

UPLOAD_FOLDER = os.path.join(DATA_DIR, "uploads")
os.makedirs(UPLOAD_FOLDER, exist_ok=True)
ALLOWED_EXT = {"png", "jpg", "jpeg", "webp", "gif"}

app = Flask(__name__)
app.config["SECRET_KEY"] = os.environ.get("SECRET_KEY", "cambia-esta-clave-en-produccion")
app.config["SQLALCHEMY_DATABASE_URI"] = "sqlite:///" + os.path.join(DATA_DIR, "nitido.db")
app.config["SQLALCHEMY_TRACK_MODIFICATIONS"] = False
app.config["UPLOAD_FOLDER"] = UPLOAD_FOLDER
app.config["MAX_CONTENT_LENGTH"] = 5 * 1024 * 1024  # 5MB por imagen

db.init_app(app)

ADMIN_USERNAME = os.environ.get("ADMIN_USERNAME", "admin")
ADMIN_PASSWORD_HASH = os.environ.get(
    "ADMIN_PASSWORD_HASH",
    generate_password_hash(os.environ.get("ADMIN_PASSWORD", "cambiar123"))
)


@app.route("/uploads/<path:filename>")
def uploaded_file(filename):
    """Sirve las imágenes subidas (productos, logo, fotos del local) desde DATA_DIR,
    que puede estar fuera de la carpeta static/ cuando corre sobre un disco persistente."""
    return send_from_directory(UPLOAD_FOLDER, filename)



# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------
def get_setting(key):
    row = Setting.query.get(key)
    return row.value if row else DEFAULT_SETTINGS.get(key, "")


def set_setting(key, value):
    row = Setting.query.get(key)
    if row:
        row.value = value
    else:
        row = Setting(key=key, value=value)
        db.session.add(row)


def get_all_settings():
    return {k: get_setting(k) for k in DEFAULT_SETTINGS}


def admin_required(view):
    @wraps(view)
    def wrapped(*args, **kwargs):
        if not session.get("is_admin"):
            return redirect(url_for("admin_login", next=request.path))
        return view(*args, **kwargs)
    return wrapped


def allowed_file(filename):
    return "." in filename and filename.rsplit(".", 1)[1].lower() in ALLOWED_EXT


def slugify(text):
    text = re.sub(r"[^a-zA-Z0-9]+", "-", text.strip().lower()).strip("-")
    return text or uuid.uuid4().hex[:8]


# ---------------------------------------------------------------------------
# STOREFRONT (público)
# ---------------------------------------------------------------------------
@app.route("/")
def storefront():
    return render_template("index.html")


@app.route("/api/products")
def api_products():
    products = Product.query.filter_by(active=True).order_by(Product.sort_order).all()
    return jsonify([p.to_dict() for p in products])


@app.route("/api/settings")
def api_settings():
    s = get_all_settings()
    # nunca exponemos el access token privado de Mercado Pago al frontend
    return jsonify({
        "shipping_cost": int(s["shipping_cost"] or 0),
        "free_shipping_from": int(s["free_shipping_from"]) if s["free_shipping_from"] else None,
        "min_order_amount": int(s["min_order_amount"] or 0),
        "delivery_hours": s["delivery_hours"],
        "store_name": s["store_name"],
        "whatsapp_number": s["whatsapp_number"],
        "mp_enabled": bool(s["mp_public_key"] and s["mp_access_token"]),
        "mp_public_key": s["mp_public_key"],
        "store_logo": s["store_logo"],
        "store_address": s["store_address"],
        "store_photo_1": s["store_photo_1"],
        "store_photo_2": s["store_photo_2"],
        "bulk_note": s["bulk_note"],
    })


@app.route("/api/orders", methods=["POST"])
def api_create_order():
    data = request.get_json(force=True, silent=True) or {}

    required = ["nombre", "apellido", "direccion", "barrio", "telefono", "metodo_pago", "items"]
    if not all(data.get(f) for f in required):
        return jsonify({"error": "Faltan datos obligatorios."}), 400

    telefono_digits = re.sub(r"\D", "", data["telefono"])
    if not (8 <= len(telefono_digits) <= 15):
        return jsonify({"error": "Teléfono inválido."}), 400

    if not data["items"]:
        return jsonify({"error": "El carrito está vacío."}), 400

    settings = get_all_settings()
    subtotal = sum(int(i["price"]) * int(i["qty"]) for i in data["items"])
    free_from = int(settings["free_shipping_from"]) if settings["free_shipping_from"] else None
    shipping = 0 if (free_from is not None and subtotal >= free_from) else int(settings["shipping_cost"] or 0)
    total = subtotal + shipping

    min_order = int(settings["min_order_amount"] or 0)
    if subtotal < min_order:
        return jsonify({"error": f"El pedido mínimo es ${min_order}."}), 400

    order = Order(
        nombre=data["nombre"], apellido=data["apellido"], direccion=data["direccion"],
        barrio=data["barrio"], telefono=telefono_digits, metodo_pago=data["metodo_pago"],
        notas=data.get("notas", ""), subtotal=subtotal, envio=shipping, total=total,
    )
    for item in data["items"]:
        order.items.append(OrderItem(
            product_name=item["productName"], variant_label=item["variantLabel"],
            price=int(item["price"]), qty=int(item["qty"]),
        ))
    db.session.add(order)
    db.session.commit()

    # Mensaje de WhatsApp
    lines = [f"🧼 *NUEVO PEDIDO #{order.id} — {settings['store_name']}*", ""]
    lines.append(f"*Cliente:* {order.nombre} {order.apellido}")
    lines.append(f"*Dirección:* {order.direccion}, Barrio {order.barrio}")
    lines.append(f"*Teléfono:* {order.telefono}")
    lines.append(f"*Pago:* {order.metodo_pago}")
    if order.notas:
        lines.append(f"*Notas:* {order.notas}")
    lines.append("")
    lines.append("*Detalle del pedido:*")
    for it in order.items:
        lines.append(f"• {it.qty}x {it.product_name} — {it.variant_label} — ${it.price * it.qty:,}".replace(",", "."))
    lines.append("")
    lines.append(f"Subtotal: ${subtotal:,}".replace(",", "."))
    lines.append(f"Envío: {'Gratis' if shipping == 0 else '$' + f'{shipping:,}'.replace(',', '.')}")
    lines.append(f"*TOTAL: ${total:,}*".replace(",", "."))
    whatsapp_message = "\n".join(lines)

    import urllib.parse
    whatsapp_url = f"https://wa.me/{settings['whatsapp_number']}?text={urllib.parse.quote(whatsapp_message)}"

    response = {"order_id": order.id, "whatsapp_url": whatsapp_url, "total": total}

    # Mercado Pago (opcional, solo si el negocio cargó sus credenciales)
    if data["metodo_pago"] == "Mercado Pago" and settings["mp_access_token"]:
        try:
            import mercadopago
            sdk = mercadopago.SDK(settings["mp_access_token"])
            preference_data = {
                "items": [{
                    "title": f"Pedido #{order.id} - {settings['store_name']}",
                    "quantity": 1,
                    "unit_price": float(total),
                    "currency_id": "ARS",
                }],
                "external_reference": str(order.id),
            }
            pref = sdk.preference().create(preference_data)
            init_point = pref["response"].get("init_point")
            order.mp_preference_id = pref["response"].get("id")
            db.session.commit()
            response["mp_checkout_url"] = init_point
        except Exception as e:
            response["mp_error"] = "No se pudo iniciar Mercado Pago, se continúa por WhatsApp."

    return jsonify(response), 201


# ---------------------------------------------------------------------------
# ADMIN — autenticación
# ---------------------------------------------------------------------------
@app.route("/admin/login", methods=["GET", "POST"])
def admin_login():
    if request.method == "POST":
        username = request.form.get("username", "")
        password = request.form.get("password", "")
        if username == ADMIN_USERNAME and check_password_hash(ADMIN_PASSWORD_HASH, password):
            session["is_admin"] = True
            return redirect(request.args.get("next") or url_for("admin_dashboard"))
        flash("Usuario o contraseña incorrectos.", "error")
    return render_template("admin/login.html")


@app.route("/admin/logout")
def admin_logout():
    session.pop("is_admin", None)
    return redirect(url_for("admin_login"))


# ---------------------------------------------------------------------------
# ADMIN — dashboard
# ---------------------------------------------------------------------------
@app.route("/admin")
@admin_required
def admin_dashboard():
    total_orders = Order.query.count()
    revenue = db.session.query(db.func.sum(Order.total)).filter(Order.estado != "Cancelado").scalar() or 0
    pending = Order.query.filter_by(estado="Nuevo").count()
    products_count = Product.query.count()
    recent_orders = Order.query.order_by(Order.created_at.desc()).limit(6).all()
    return render_template(
        "admin/dashboard.html", total_orders=total_orders, revenue=revenue,
        pending=pending, products_count=products_count, recent_orders=recent_orders,
    )


# ---------------------------------------------------------------------------
# ADMIN — productos
# ---------------------------------------------------------------------------
@app.route("/admin/products")
@admin_required
def admin_products():
    products = Product.query.order_by(Product.sort_order).all()
    return render_template("admin/products.html", products=products)


@app.route("/admin/products/import/template.csv")
@admin_required
def admin_products_import_template():
    import io, csv
    from flask import Response

    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(["id", "name", "category", "emoji", "image_url", "variant_label", "variant_price", "variant_stock", "is_bulk", "bulk_unit", "bulk_min", "bulk_step"])
    writer.writerow(["glade-aero", "Glade Aerosol Ambiental", "Aromatizantes", "🌸", "", "Aroma: Lavanda", "3200", "1", "", "", "", ""])
    writer.writerow(["glade-aero", "Glade Aerosol Ambiental", "Aromatizantes", "🌸", "", "Aroma: Paraíso Floral", "3200", "1", "", "", "", ""])
    writer.writerow(["pantene-shampoo", "Pantene Shampoo", "Cuidado Personal", "🧴", "", "Contenido: 200ml", "2400", "1", "", "", "", ""])
    writer.writerow(["pantene-shampoo", "Pantene Shampoo", "Cuidado Personal", "🧴", "", "Contenido: 400ml", "3900", "0", "", "", "", ""])
    writer.writerow(["detergente-granel", "Detergente Líquido a Granel", "A Granel", "🛢️", "", "", "1500", "1", "1", "litro", "0.5", "0.5"])
    return Response(
        buf.getvalue(), mimetype="text/csv",
        headers={"Content-Disposition": "attachment; filename=plantilla-productos.csv"},
    )


@app.route("/admin/products/import", methods=["GET", "POST"])
@admin_required
def admin_products_import():
    if request.method == "GET":
        return render_template("admin/products_import.html", result=None)

    file = request.files.get("import_file")
    if not file or not file.filename:
        flash("Elegí un archivo CSV o Excel para importar.", "error")
        return redirect(url_for("admin_products_import"))

    ext = file.filename.rsplit(".", 1)[-1].lower() if "." in file.filename else ""
    if ext not in ("csv", "xlsx", "xls"):
        flash("El archivo tiene que ser .csv, .xlsx o .xls.", "error")
        return redirect(url_for("admin_products_import"))

    try:
        rows = _parse_import_file(file, ext)
    except Exception as e:
        flash(f"No pudimos leer el archivo: {e}", "error")
        return redirect(url_for("admin_products_import"))

    result = _apply_import_rows(rows)
    db.session.commit()
    return render_template("admin/products_import.html", result=result)


def _parse_import_file(file, ext):
    """Devuelve una lista de dicts, una por fila, con las columnas esperadas."""
    expected = [
        "id", "name", "category", "emoji", "image_url",
        "variant_label", "variant_price", "variant_stock",
        "is_bulk", "bulk_unit", "bulk_min", "bulk_step",
    ]
    rows = []

    if ext == "csv":
        import csv, io
        content = file.read().decode("utf-8-sig")
        reader = csv.DictReader(io.StringIO(content))
        for r in reader:
            rows.append({k: (r.get(k) or "").strip() for k in expected})
    else:
        import openpyxl
        wb = openpyxl.load_workbook(file, data_only=True)
        sheet = wb.active
        rows_iter = sheet.iter_rows(values_only=True)
        headers = [str(h).strip().lower() if h else "" for h in next(rows_iter)]
        for raw in rows_iter:
            if raw is None or all(c is None for c in raw):
                continue
            r = dict(zip(headers, raw))
            rows.append({k: (str(r.get(k)).strip() if r.get(k) is not None else "") for k in expected})

    return rows


def _apply_import_rows(rows):
    products_created = 0
    products_updated = 0
    variants_count = 0
    skipped = []
    groups = []       # lista ordenada de claves de grupo
    grouped = {}       # clave -> {info del producto, variantes: []}

    def truthy(v):
        return str(v).strip().lower() in ("1", "true", "si", "sí")

    for i, row in enumerate(rows, start=2):  # fila 2 = primera fila de datos (1 es encabezado)
        name = row.get("name", "").strip()
        category = row.get("category", "").strip()
        price_raw = row.get("variant_price", "").strip()
        is_bulk_row = truthy(row.get("is_bulk", ""))
        label = row.get("variant_label", "").strip()

        if not name or not category or not price_raw or (not is_bulk_row and not label):
            skipped.append(f"Fila {i}: faltan datos obligatorios (nombre, categoría, variante o precio).")
            continue
        try:
            price = int(float(price_raw))
        except ValueError:
            skipped.append(f"Fila {i}: el precio '{price_raw}' no es un número válido.")
            continue

        key = row.get("id", "").strip() or slugify(f"{name}-{category}")
        if key not in grouped:
            grouped[key] = {
                "id": row.get("id", "").strip() or None,
                "name": name, "category": category,
                "emoji": row.get("emoji", "").strip() or "🧴",
                "image": row.get("image_url", "").strip(),
                "is_bulk": is_bulk_row,
                "bulk_unit": row.get("bulk_unit", "").strip() or "litro",
                "bulk_min": float(row.get("bulk_min") or 0.5),
                "bulk_step": float(row.get("bulk_step") or 0.5),
                "variants": [],
            }
            groups.append(key)

        if is_bulk_row:
            if grouped[key]["variants"]:
                skipped.append(f"Fila {i}: este producto a granel ya tiene un precio cargado, se ignora esta fila extra.")
                continue
            stock_raw = row.get("variant_stock", "1").strip().lower()
            stock = stock_raw not in ("0", "false", "no", "")
            grouped[key]["variants"].append({"label": f"Precio por {grouped[key]['bulk_unit']}", "price": price, "stock": stock})
            variants_count += 1
        else:
            stock_raw = row.get("variant_stock", "1").strip().lower()
            stock = stock_raw not in ("0", "false", "no", "")
            grouped[key]["variants"].append({"label": label, "price": price, "stock": stock})
            variants_count += 1

    for key in groups:
        data = grouped[key]
        pid = slugify(data["id"]) if data["id"] else key
        product = Product.query.get(pid)
        if product is None:
            base_id = pid
            i = 2
            while Product.query.get(pid):
                pid = f"{base_id}-{i}"
                i += 1
            product = Product(id=pid, sort_order=Product.query.count())
            db.session.add(product)
            products_created += 1
        else:
            products_updated += 1

        product.name = data["name"]
        product.category = data["category"]
        product.emoji = data["emoji"]
        product.is_bulk = data["is_bulk"]
        if data["is_bulk"]:
            product.bulk_unit = data["bulk_unit"]
            product.bulk_min = data["bulk_min"]
            product.bulk_step = data["bulk_step"]
        if data["image"]:
            product.image = data["image"]
        if not hasattr(product, "active") or product.active is None:
            product.active = True

        Variant.query.filter_by(product_id=product.id).delete()
        for vidx, v in enumerate(data["variants"]):
            vid = "bulk" if data["is_bulk"] else slugify(v["label"])
            db.session.add(Variant(
                product_id=product.id, variant_id=vid,
                label=v["label"], price=v["price"], stock=v["stock"], sort_order=vidx,
            ))

    return {
        "products_created": products_created,
        "products_updated": products_updated,
        "variants_count": variants_count,
        "skipped": skipped[:20],
        "skipped_total": len(skipped),
    }


@app.route("/admin/products/new", methods=["GET", "POST"])
@admin_required
def admin_product_new():
    if request.method == "POST":
        return _save_product(None)
    return render_template("admin/product_form.html", product=None)


@app.route("/admin/products/<product_id>/edit", methods=["GET", "POST"])
@admin_required
def admin_product_edit(product_id):
    product = Product.query.get_or_404(product_id)
    if request.method == "POST":
        return _save_product(product)
    return render_template("admin/product_form.html", product=product)


def _save_product(product):
    name = request.form.get("name", "").strip()
    category = request.form.get("category", "").strip()
    emoji = request.form.get("emoji", "🧴").strip() or "🧴"
    active = request.form.get("active") == "on"
    is_bulk = request.form.get("is_bulk") == "on"

    if not name or not category:
        flash("Nombre y categoría son obligatorios.", "error")
        return redirect(request.referrer)

    if is_bulk:
        bulk_price_raw = request.form.get("bulk_price", "").strip()
        bulk_unit = request.form.get("bulk_unit", "litro").strip() or "litro"
        try:
            bulk_price = int(float(bulk_price_raw))
            bulk_min = float(request.form.get("bulk_min", "0.5") or 0.5)
            bulk_step = float(request.form.get("bulk_step", "0.5") or 0.5)
        except ValueError:
            flash("Revisá que el precio, la cantidad mínima y el incremento sean números válidos.", "error")
            return redirect(request.referrer)
        if bulk_price <= 0 or bulk_min <= 0 or bulk_step <= 0:
            flash("El precio, la cantidad mínima y el incremento tienen que ser mayores a cero.", "error")
            return redirect(request.referrer)
        bulk_stock = request.form.get("bulk_stock") == "on"
    else:
        # Variantes: llegan como listas paralelas variant_label[], variant_price[], variant_stock[]
        labels = request.form.getlist("variant_label")
        prices = request.form.getlist("variant_price")
        variant_ids = request.form.getlist("variant_id")
        stock_flags = request.form.getlist("variant_stock_flag")  # un valor por fila, "1" o "0"

        if not any(l.strip() for l in labels):
            flash("El producto necesita al menos una variante con nombre (ej. 'Contenido: 500ml').", "error")
            return redirect(request.referrer)

    is_new = product is None
    if is_new:
        base_id = slugify(name)
        pid = base_id
        i = 2
        while Product.query.get(pid):
            pid = f"{base_id}-{i}"
            i += 1
        product = Product(id=pid, sort_order=Product.query.count())
        db.session.add(product)

    product.name = name
    product.category = category
    product.emoji = emoji
    product.active = active
    product.is_bulk = is_bulk

    # Imagen
    file = request.files.get("image_file")
    if file and file.filename and allowed_file(file.filename):
        filename = secure_filename(f"{product.id}-{uuid.uuid4().hex[:6]}.{file.filename.rsplit('.', 1)[1].lower()}")
        file.save(os.path.join(app.config["UPLOAD_FOLDER"], filename))
        product.image = f"/uploads/{filename}"
    elif request.form.get("image_url"):
        product.image = request.form.get("image_url").strip()

    Variant.query.filter_by(product_id=product.id).delete()

    if is_bulk:
        product.bulk_unit = bulk_unit
        product.bulk_min = bulk_min
        product.bulk_step = bulk_step
        db.session.add(Variant(
            product_id=product.id, variant_id="bulk",
            label=f"Precio por {bulk_unit}", price=bulk_price, stock=bulk_stock, sort_order=0,
        ))
    else:
        for idx, label in enumerate(labels):
            label = label.strip()
            if not label:
                continue
            price = int(prices[idx]) if idx < len(prices) and prices[idx] else 0
            stock = stock_flags[idx] == "1" if idx < len(stock_flags) else True
            vid = variant_ids[idx].strip() if idx < len(variant_ids) and variant_ids[idx].strip() else slugify(label)
            db.session.add(Variant(
                product_id=product.id, variant_id=vid, label=label,
                price=price, stock=stock, sort_order=idx,
            ))

    db.session.commit()
    flash(f"Producto '{product.name}' guardado.", "success")
    return redirect(url_for("admin_products"))


@app.route("/admin/products/<product_id>/delete", methods=["POST"])
@admin_required
def admin_product_delete(product_id):
    product = Product.query.get_or_404(product_id)
    db.session.delete(product)
    db.session.commit()
    flash("Producto eliminado.", "success")
    return redirect(url_for("admin_products"))


@app.route("/admin/products/<product_id>/toggle", methods=["POST"])
@admin_required
def admin_product_toggle(product_id):
    product = Product.query.get_or_404(product_id)
    product.active = not product.active
    db.session.commit()
    return redirect(url_for("admin_products"))


# ---------------------------------------------------------------------------
# ADMIN — pedidos
# ---------------------------------------------------------------------------
@app.route("/admin/orders")
@admin_required
def admin_orders():
    estado_filtro = request.args.get("estado", "")
    query = Order.query.order_by(Order.created_at.desc())
    if estado_filtro:
        query = query.filter_by(estado=estado_filtro)
    orders = query.all()
    return render_template("admin/orders.html", orders=orders, estado_filtro=estado_filtro)


@app.route("/admin/orders/<int:order_id>/estado", methods=["POST"])
@admin_required
def admin_order_estado(order_id):
    order = Order.query.get_or_404(order_id)
    order.estado = request.form.get("estado", order.estado)
    db.session.commit()
    return redirect(url_for("admin_orders"))


# ---------------------------------------------------------------------------
# ADMIN — configuración
# ---------------------------------------------------------------------------
@app.route("/admin/settings", methods=["GET", "POST"])
@admin_required
def admin_settings():
    if request.method == "POST":
        text_fields = [k for k in DEFAULT_SETTINGS if k not in ("store_logo", "store_photo_1", "store_photo_2")]
        for key in text_fields:
            if key in request.form:
                set_setting(key, request.form.get(key, "").strip())

        for image_key in ("store_logo", "store_photo_1", "store_photo_2"):
            file = request.files.get(image_key)
            if file and file.filename and allowed_file(file.filename):
                filename = secure_filename(f"{image_key}-{uuid.uuid4().hex[:8]}.{file.filename.rsplit('.', 1)[1].lower()}")
                file.save(os.path.join(app.config["UPLOAD_FOLDER"], filename))
                set_setting(image_key, f"/uploads/{filename}")

        db.session.commit()
        flash("Configuración actualizada.", "success")
        return redirect(url_for("admin_settings"))
    return render_template("admin/settings.html", settings=get_all_settings())


# ---------------------------------------------------------------------------
# ADMIN — reportes de ventas
# ---------------------------------------------------------------------------
@app.route("/admin/reports")
@admin_required
def admin_reports():
    from datetime import datetime, timedelta
    from sqlalchemy import func

    since = datetime.utcnow() - timedelta(days=14)
    valid_orders = Order.query.filter(Order.estado != "Cancelado")

    # Ventas por día (últimos 14 días)
    daily_rows = (
        db.session.query(
            func.date(Order.created_at).label("day"),
            func.sum(Order.total).label("total"),
            func.count(Order.id).label("count"),
        )
        .filter(Order.estado != "Cancelado", Order.created_at >= since)
        .group_by(func.date(Order.created_at))
        .order_by(func.date(Order.created_at))
        .all()
    )
    daily_sales = [{"day": r.day, "total": r.total or 0, "count": r.count} for r in daily_rows]
    max_daily = max([d["total"] for d in daily_sales], default=0) or 1

    # Productos más vendidos (por cantidad), excluyendo pedidos cancelados
    top_rows = (
        db.session.query(
            OrderItem.product_name,
            func.sum(OrderItem.qty).label("qty"),
            func.sum(OrderItem.price * OrderItem.qty).label("revenue"),
        )
        .join(Order, Order.id == OrderItem.order_id)
        .filter(Order.estado != "Cancelado")
        .group_by(OrderItem.product_name)
        .order_by(func.sum(OrderItem.qty).desc())
        .limit(8)
        .all()
    )
    top_products = [{"name": r.product_name, "qty": r.qty, "revenue": r.revenue} for r in top_rows]

    total_revenue_30d = (
        db.session.query(func.sum(Order.total))
        .filter(Order.estado != "Cancelado", Order.created_at >= datetime.utcnow() - timedelta(days=30))
        .scalar() or 0
    )
    orders_30d = (
        Order.query.filter(Order.estado != "Cancelado", Order.created_at >= datetime.utcnow() - timedelta(days=30)).count()
    )
    avg_ticket = int(total_revenue_30d / orders_30d) if orders_30d else 0

    return render_template(
        "admin/reports.html", daily_sales=daily_sales, max_daily=max_daily,
        top_products=top_products, total_revenue_30d=total_revenue_30d,
        orders_30d=orders_30d, avg_ticket=avg_ticket,
    )


# ---------------------------------------------------------------------------
# Bootstrap
# ---------------------------------------------------------------------------
def seed_demo_data():
    if Product.query.count() > 0:
        return
    demo = [
        ("glade-aero", "Glade Aerosol Ambiental", "Aromatizantes", "🌸", [
            ("lavanda", "Aroma: Lavanda", 3200, True),
            ("paraiso", "Aroma: Paraíso Floral", 3200, True),
        ]),
        ("pantene-shampoo", "Pantene Shampoo", "Cuidado Personal", "🧴", [
            ("200", "Contenido: 200ml", 2400, True),
            ("400", "Contenido: 400ml", 3900, True),
        ]),
        ("cif-crema", "Cif Crema Multiuso", "Limpieza del Hogar", "🧽", [
            ("limon", "Aroma: Limón — 500g", 2100, True),
        ]),
        ("papel-higienico", "Papel Higiénico Hoja Doble", "Bazar & Descartables", "🧻", [
            ("x4", "Presentación: Pack x4", 2200, True),
            ("x12", "Presentación: Pack x12", 6100, True),
        ]),
    ]
    for idx, (pid, name, cat, emoji, variants) in enumerate(demo):
        p = Product(id=pid, name=name, category=cat, emoji=emoji, sort_order=idx)
        for vidx, (vid, label, price, stock) in enumerate(variants):
            p.variants.append(Variant(variant_id=vid, label=label, price=price, stock=stock, sort_order=vidx))
        db.session.add(p)
    db.session.commit()


with app.app_context():
    db.create_all()
    for k, v in DEFAULT_SETTINGS.items():
        if not Setting.query.get(k):
            db.session.add(Setting(key=k, value=v))
    db.session.commit()
    seed_demo_data()


if __name__ == "__main__":
    app.run(debug=True, host="0.0.0.0", port=5000)
