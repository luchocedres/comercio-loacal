from datetime import datetime
from extensions import db


class Product(db.Model):
    id = db.Column(db.String(60), primary_key=True)
    name = db.Column(db.String(200), nullable=False)
    category = db.Column(db.String(100), nullable=False)
    emoji = db.Column(db.String(10), default="🧴")
    image = db.Column(db.String(300))
    active = db.Column(db.Boolean, default=True)
    sort_order = db.Column(db.Integer, default=0)
    # Venta a granel: el cliente elige la cantidad libremente (ej. 2.5 litros)
    # en vez de elegir entre variantes de tamaño fijo.
    is_bulk = db.Column(db.Boolean, default=False)
    bulk_unit = db.Column(db.String(30), default="litro")   # "litro", "kg", etc.
    bulk_min = db.Column(db.Float, default=0.5)               # cantidad mínima permitida
    bulk_step = db.Column(db.Float, default=0.5)               # incremento del selector
    variants = db.relationship(
        "Variant", backref="product", cascade="all, delete-orphan",
        order_by="Variant.sort_order"
    )

    def to_dict(self):
        return {
            "id": self.id,
            "name": self.name,
            "category": self.category,
            "emoji": self.emoji,
            "image": self.image,
            "is_bulk": bool(self.is_bulk),
            "bulk_unit": self.bulk_unit,
            "bulk_min": self.bulk_min,
            "bulk_step": self.bulk_step,
            "variants": [v.to_dict() for v in self.variants],
        }


class Variant(db.Model):
    id = db.Column(db.Integer, primary_key=True)
    product_id = db.Column(db.String(60), db.ForeignKey("product.id"), nullable=False)
    variant_id = db.Column(db.String(60), nullable=False)  # slug único dentro del producto
    label = db.Column(db.String(200), nullable=False)
    price = db.Column(db.Integer, nullable=False)
    stock = db.Column(db.Boolean, default=True)
    sort_order = db.Column(db.Integer, default=0)

    def to_dict(self):
        return {"id": self.variant_id, "label": self.label, "price": self.price, "stock": self.stock}


class Order(db.Model):
    id = db.Column(db.Integer, primary_key=True)
    created_at = db.Column(db.DateTime, default=datetime.utcnow)
    nombre = db.Column(db.String(100))
    apellido = db.Column(db.String(100))
    direccion = db.Column(db.String(300))
    barrio = db.Column(db.String(100))
    telefono = db.Column(db.String(30))
    metodo_pago = db.Column(db.String(50))
    notas = db.Column(db.Text)
    subtotal = db.Column(db.Integer)
    envio = db.Column(db.Integer)
    total = db.Column(db.Integer)
    estado = db.Column(db.String(30), default="Nuevo")  # Nuevo, Confirmado, Entregado, Cancelado
    mp_preference_id = db.Column(db.String(100))
    items = db.relationship("OrderItem", backref="order", cascade="all, delete-orphan")

    def to_dict(self):
        return {
            "id": self.id,
            "created_at": self.created_at.strftime("%d/%m/%Y %H:%M"),
            "nombre": self.nombre,
            "apellido": self.apellido,
            "direccion": self.direccion,
            "barrio": self.barrio,
            "telefono": self.telefono,
            "metodo_pago": self.metodo_pago,
            "notas": self.notas,
            "subtotal": self.subtotal,
            "envio": self.envio,
            "total": self.total,
            "estado": self.estado,
            "items": [i.to_dict() for i in self.items],
        }


class OrderItem(db.Model):
    id = db.Column(db.Integer, primary_key=True)
    order_id = db.Column(db.Integer, db.ForeignKey("order.id"), nullable=False)
    product_name = db.Column(db.String(200))
    variant_label = db.Column(db.String(200))
    price = db.Column(db.Integer)
    qty = db.Column(db.Integer)

    def to_dict(self):
        return {
            "product_name": self.product_name,
            "variant_label": self.variant_label,
            "price": self.price,
            "qty": self.qty,
        }


class Setting(db.Model):
    """Configuración editable desde el panel de admin (clave/valor)."""
    key = db.Column(db.String(60), primary_key=True)
    value = db.Column(db.String(500))


DEFAULT_SETTINGS = {
    "whatsapp_number": "5493446000000",
    "shipping_cost": "800",
    "free_shipping_from": "15000",
    "min_order_amount": "0",
    "delivery_hours": "Lunes a sábados de 9 a 19hs",
    "store_name": "Nítido",
    "mp_public_key": "",
    "mp_access_token": "",
    "store_logo": "",
    "store_address": "",
    "store_photo_1": "",
    "store_photo_2": "",
    "bulk_note": "Los productos a granel se entregan en el envase que tengamos disponible. Si preferís traer el tuyo, contanos por WhatsApp al confirmar el pedido.",
}
