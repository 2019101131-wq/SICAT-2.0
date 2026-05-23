# 🌾 TRITICUM HMI — Sistema de Control de Acondicionamiento de Trigo

Sistema web industrial para control y monitoreo en tiempo real del acondicionamiento de trigo.

**Estilo:** SIMATIC HMI | **BD:** JSONBin.io (cloud REST) | **Stack:** HTML + CSS + JS puro

---

## 🚀 Deploy en GitHub Pages

```bash
# 1. Crear repositorio en GitHub (público)
# 2. Subir los 3 archivos:
#    index.html, style.css, app.js

# 3. Ir a Settings → Pages → Source: "Deploy from branch" → main / root
# 4. El sistema estará en: https://tuusuario.github.io/triticum-hmi/
```

---

## 🗄️ Configuración de Base de Datos (JSONBin.io)

1. Crear cuenta gratis en [jsonbin.io](https://jsonbin.io)
2. Ir a **API Keys** → copiar el **X-Master-Key**
3. En el sistema, ir a **Configuración**
4. Pegar la clave → clic en **"Guardar y Conectar"**
5. El Bin se crea automáticamente en la nube

> ✅ Todos los registros se guardan en la nube y son accesibles desde cualquier equipo.

---

## ✨ Funcionalidades

| Función | Estado |
|---------|--------|
| Registro manual de trigo | ✅ |
| Cálculos automáticos | ✅ |
| Estados automáticos por tiempo | ✅ |
| Dashboard con KPIs | ✅ |
| Barras de progreso en tiempo real | ✅ |
| Alertas visuales (vencidos/listos) | ✅ |
| Reloj en vivo | ✅ |
| Filtros por fecha/código/turno/estado | ✅ |
| Exportación a Excel (.xlsx) | ✅ |
| Edición de registros | ✅ |
| Eliminación con confirmación | ✅ |
| Limpiar todos los registros | ✅ |
| Auto-sync cada 60 segundos | ✅ |
| Multi-usuario / multi-equipo | ✅ |
| Persistencia permanente | ✅ |
| Responsive (móvil/tablet/desktop) | ✅ |

---

## 📊 Estados del Trigo

| Estado | Condición | Color |
|--------|-----------|-------|
| Pendiente | Sin iniciar | Azul claro |
| En acondicionamiento | < 24h | Amarillo 🟡 |
| Acondicionado +24h | 24h–36h | Azul info |
| Listo para molienda | = 24h exacto | Verde 🟢 |
| Vencido | > 36h | Rojo 🔴 |

---

## 📁 Archivos

```
triticum-hmi/
├── index.html    # Estructura HTML, sidebar, secciones
├── style.css     # Diseño industrial SIMATIC HMI
├── app.js        # Lógica CRUD, JSONBin API, cálculos
└── README.md     # Este archivo
```

---

## 🔧 Requisitos

- Cuenta gratuita en [jsonbin.io](https://jsonbin.io) (500 requests/mes gratis; planes pagos para producción)
- Navegador moderno
- Conexión a internet

---

## 📡 Arquitectura

```
Navegador (HTML/CSS/JS)
        ↕  HTTPS/REST
   JSONBin.io API
   (Base de datos cloud)
        ↕
  Cualquier equipo
  con internet
```

---

*TRITICUM HMI v2.4 — Desarrollado con HTML, CSS y JavaScript puro.*
