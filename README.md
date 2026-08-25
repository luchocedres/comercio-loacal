# Nítido — Tienda online + Panel de administración

E-commerce completo para un negocio de limpieza y cuidado personal en Gualeguaychú:
catálogo con variantes, carrito, checkout con validaciones, pedidos por WhatsApp,
pago opcional con Mercado Pago, y panel de administración para cargar productos y
ver pedidos sin tocar código.

## 1. Instalación

Necesitás Python 3.10 o superior.

```bash
cd backend
python3 -m venv venv
source venv/bin/activate        # en Windows: venv\Scripts\activate
pip install -r requirements.txt
```

Copiá el archivo de ejemplo de variables de entorno y completá tus datos:

```bash
cp .env.example .env
```

Editá `.env` y cambiá al menos `ADMIN_USERNAME`, `ADMIN_PASSWORD` y `SECRET_KEY`.

## 2. Levantar el proyecto

```bash
python3 app.py
```

- Tienda: http://127.0.0.1:5000/
- Panel de administración: http://127.0.0.1:5000/admin
  (usuario/contraseña: los que pusiste en `.env`, por defecto `admin` / `cambiar123`)

La primera vez que corre, crea automáticamente la base de datos (`nitido.db`) con
4 productos de ejemplo para que puedas probar el flujo completo.

## 3. Configurar tu negocio real

Todo esto se hace desde el panel, en **Configuración** (`/admin/settings`), sin tocar código:

- Logo del negocio y fotos del local (se muestran en la tienda).
- Dirección del local (muestra automáticamente un mapa en la tienda; dejala vacía si no querés mostrar ubicación).
- Número de WhatsApp del negocio (los pedidos llegan ahí).
- Costo de envío y monto a partir del cual el envío es gratis.
- Pedido mínimo (opcional).
- Horario de entregas.
- Credenciales de Mercado Pago (opcional — si las completás, aparece "Mercado Pago"
  como método de pago en el checkout).

Después cargá tus productos reales en **Productos** (`/admin/products`): nombre,
categoría, foto (subida de archivo o URL), y sus variantes con precio y stock. Si
tenés muchos productos, usá **Importar productos masivamente** (link arriba de la
lista) para cargarlos todos de una desde un Excel o CSV en vez de uno por uno —
descargá la plantilla desde ahí mismo para ver el formato exacto.

### Productos a granel (venta suelta)

Si vendés algo por cantidad libre (ej. detergente por litro, en vez de en botellas
de tamaño fijo), al crear o editar un producto tildá **"Se vende a granel"**.
En vez de elegir entre variantes de tamaño fijo, el cliente va a poder escribir la
cantidad exacta que quiere (ej. 2.5 litros) y el precio se calcula solo, según el
precio por unidad, la cantidad mínima y el incremento que definas. También se puede
cargar así desde la importación masiva (columnas `is_bulk`, `bulk_unit`, `bulk_min`,
`bulk_step` en la plantilla).

Como el pedido es online, no tiene sentido exigirle al cliente que traiga su propio
envase — por eso esto se maneja como una nota opcional (editable en
Configuración → "Nota sobre productos a granel"), no como un requisito.

## 4. Pedidos y reportes

Cada pedido queda guardado en la base de datos y visible en **Pedidos**
(`/admin/orders`), con estado (Nuevo / Confirmado / Entregado / Cancelado) que podés
ir actualizando a medida que los gestionás. Al mismo tiempo, se le arma automáticamente
al cliente el link de WhatsApp con el resumen para que te lo confirme.

En **Reportes** (`/admin/reports`) podés ver la facturación de los últimos 30 días,
el gráfico de ventas por día, y qué productos son los más vendidos — útil para saber
qué reponer primero.

## 5. Mercado Pago (opcional)

Si querés cobrar online, necesitás una cuenta de Mercado Pago y tus credenciales de
producción (Public Key y Access Token), que se consiguen en
Mercado Pago → Tu negocio → Configuración → Credenciales. Pegalas en
`/admin/settings`. Mientras no las completes, el checkout solo ofrece Efectivo y
Transferencia — no hace falta nada más para que el resto de la tienda funcione.

## 6. Estructura del proyecto

```
backend/
├── app.py                  # rutas y lógica principal (Flask)
├── models.py                # modelos de base de datos
├── extensions.py            # instancia de SQLAlchemy
├── requirements.txt
├── Procfile                  # comando de arranque para Render/hosting
├── render.yaml                # configuración de despliegue en Render (disco, env vars)
├── .env.example
├── .gitignore
├── uploads/                   # fotos de productos, logo y fotos del local (no se sube a git)
├── static/
│   ├── css/styles.css
│   └── js/store.js           # lógica del storefront (carrito, checkout, filtros)
└── templates/
    ├── index.html             # tienda pública
    └── admin/                 # panel de administración
```

## 7. Publicarlo en Render

Render necesita que el proyecto esté en un repositorio de Git (GitHub, GitLab o
Bitbucket) — no se puede subir el zip directo. Son 3 partes: subir el código a
GitHub, crear el servicio en Render, y cargar tus variables de entorno.

### 7.1 Subir el proyecto a GitHub

Si nunca usaste git, instalalo primero (https://git-scm.com/downloads) y creá una
cuenta gratis en https://github.com. Después, desde la carpeta `backend`:

```bash
git init
git add .
git commit -m "Primera versión de la tienda"
```

Andá a GitHub, creá un repositorio nuevo (vacío, sin README) y copiá los comandos
que te muestra para "push an existing repository", algo como:

```bash
git remote add origin https://github.com/TU_USUARIO/nitido-tienda.git
git branch -M main
git push -u origin main
```

`.env`, `nitido.db` y las imágenes subidas **no se suben** (están en `.gitignore`
a propósito, para no exponer contraseñas ni pisar datos reales).

### 7.2 Crear el servicio en Render

1. Entrá a https://render.com y creá una cuenta (podés usar tu cuenta de GitHub
   para entrar directo).
2. Tocá **New +** → **Blueprint**.
3. Conectá tu repositorio de GitHub (`nitido-tienda` o como lo hayas llamado).
   Render va a detectar automáticamente el archivo `render.yaml` que ya está en
   el proyecto — ese archivo define el servicio web, el disco persistente para
   guardar la base de datos y las imágenes, y las variables de entorno.
4. Cuando te pida el valor de `ADMIN_PASSWORD`, poné una contraseña segura y
   propia (no dejes `cambiar123`).
5. Confirmá y esperá el deploy (unos 2-3 minutos la primera vez).

Al terminar te da una URL como `https://nitido-tienda.onrender.com` — esa es tu
tienda, ya online.

### 7.3 Sobre el plan gratis (importante)

Este proyecto está configurado para arrancar en el **plan gratis de Render**, ideal
para probarlo y mostrárselo al cliente antes de lanzarlo en serio. Pero tené en cuenta:

- **Sin disco persistente**: los productos, pedidos e imágenes que cargues se
  guardan en el propio servidor, y **se borran en cada redeploy** (cada vez que
  subís un cambio de código) y posiblemente también cuando el servicio se reinicia
  por inactividad. Sirve para probar el flujo completo, pero **no es seguro para
  pedidos reales de clientes** — podrías perderlos.
- **Se "duerme" tras 15 minutos sin visitas**, y tarda unos 30-50 segundos en
  reactivarse la próxima vez que alguien entra. Para una demo está bien; para el
  lanzamiento real conviene evitarlo.

Cuando estés listo para operar con pedidos reales, subí el servicio en Render al
**plan Starter** (~USD 7/mes): eso te da el servidor siempre encendido y te permite
agregar un disco persistente, para que nada se pierda. El archivo `render.yaml` ya
trae comentadas las líneas exactas que hay que sumar para hacer ese cambio — están
ahí mismo, con instrucciones.

### 7.4 Dominio propio (opcional)

Si el cliente tiene o compra un dominio propio (ej. `nitidolimpieza.com.ar`),
en Render andá a tu servicio → **Settings** → **Custom Domains**, agregalo ahí,
y seguí las instrucciones para apuntar el DNS del dominio (te dan un registro
CNAME para configurar donde compraste el dominio). Render genera el certificado
HTTPS automáticamente, sin costo extra.

### 7.5 Actualizar la tienda más adelante

Cada vez que quieras subir un cambio de código, alcanza con:

```bash
git add .
git commit -m "Descripción del cambio"
git push
```

Render detecta el push automáticamente y vuelve a desplegar la tienda sola. La
base de datos y las imágenes no se tocan gracias al disco persistente.

¿Dudas o querés que sume algo más (multi-idioma, reportes de ventas, notificaciones
por email)? Seguimos charlando por acá.
