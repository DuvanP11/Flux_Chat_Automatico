# Flux · Chat automático de Fluxa

Bandeja de chats al estilo WhatsApp donde **Flux**, el agente de Fluxa, atiende a cada cliente: saluda, responde las preguntas frecuentes, hace las preguntas filtro, mide el interés y pasa el chat a una persona cuando corresponde. Se instala como app (PWA) en Windows, Linux, macOS, Android, iPhone y iPad.

## Módulos
- **Chats**: lista con filtros, conversación y ficha del cliente (interés, etapa, respuestas filtro). «Tomar el chat» pausa a Flux; «Devolver a Flux» lo reactiva. Los *chats de prueba* permiten escribir como cliente.
- **Entrenador IA**: lo que Flux sabe (empresa, productos, cliente objetivo, tono, qué evitar), preguntas filtro, preguntas frecuentes y lecciones.
- **Laboratorio**: conversas como cliente y corriges a Flux; cada corrección se guarda como lección y, si quieres, como pregunta frecuente.
- **Ajustes**: 4 paletas de colores, instalar como app, estado de la IA y de WhatsApp.

## Cómo responde Flux
1. «No me escriban» → se despide y cierra (sin IA).
2. Con IA configurada (y bajo el tope diario): razona con todo el entrenamiento; una barrera bloquea precios, cifras o enlaces inventados.
3. Sin IA, o si falla: preguntas frecuentes + guion de preguntas filtro. No gasta tokens.

## Ejecutar en local
Requisitos: Node.js 22.5 o superior (en local usa el SQLite que trae Node; no hay que instalar base de datos).
```bash
npm install
npm run dev        # http://localhost:3000
```
En local no se pide contraseña y los datos quedan en `data/flux.db` (no se sube al repositorio). Para conectar una IA, WhatsApp, Turso o activar el ingreso, copia `.env.example` como `.env.local` y complétalo.

## Publicar en Vercel
1. **Base de datos (Turso)**: crea una cuenta en https://turso.tech → *Create database* (región cercana, p. ej. São Paulo o Virginia). Copia la **URL** (`libsql://…`) y crea un **token**. Las tablas se crean solas la primera vez.
2. **Vercel** → *Add New → Project* → importa `Flux_Chat_Automatico`. No cambies nada de la compilación.
3. En *Environment Variables* agrega:
   | Variable | Valor |
   |---|---|
   | `FLUX_USER` | el usuario para entrar |
   | `FLUX_PASSWORD` | una contraseña larga |
   | `TURSO_DATABASE_URL` | la URL de Turso |
   | `TURSO_AUTH_TOKEN` | el token de Turso |
   | `AI_*`, `WHATSAPP_*` | opcionales (ver `.env.example`) |
   | `FLUX_EMBED_ORIGINS` | `https://fluxa-ia.com` (para abrir Flux dentro del panel de Fluxa) |
   | `FLUX_SSO_SECRET` | el mismo valor largo (32+ caracteres) que en Fluxa, para entrar sin volver a pedir contraseña |
4. *Deploy*. Si falta `FLUX_PASSWORD`, Flux se queda bloqueado en la pantalla de ingreso: así nunca queda abierto en internet.
5. Si cambias variables después, vuelve a publicar (*Deployments → Redeploy*).

### Dentro del panel de Fluxa (módulo Chat)
Fluxa abre Flux en una ventana emergente (iframe). Flux solo acepta ser incrustado por los orígenes de `FLUX_EMBED_ORIGINS` (en local, por defecto `http://localhost:8000`). El acceso usa un pase firmado de 60 s (`/api/auth/sso`) con `FLUX_SSO_SECRET`, compartido con Fluxa. Recomendado: publicar Flux en un subdominio como `chat.fluxa-ia.com`, así la cookie de sesión no depende de cookies de terceros.

Con WhatsApp: la URL del webhook para Meta es `https://TU-DOMINIO/api/whatsapp/webhook` (esa ruta no pide sesión; la protege la firma de Meta).

## Estructura
```
lib/flux.js        motor de Flux (guion, IA, entrenamiento, conversaciones)
lib/ai.js          proveedor de IA compatible con OpenAI + tope diario
lib/text.js        preguntas frecuentes, bajas y barreras de contenido
lib/whatsapp.js    WhatsApp Cloud API (envío, firma del webhook)
lib/db.js          base de datos: Turso en la nube o SQLite local; entrenamiento de fábrica
lib/session.js     inicio de sesión (cookie firmada)
middleware.js      exige sesión en todo menos el ingreso y el webhook
app/               pantallas (Chats, Entrenador, Laboratorio, Ajustes) y API
public/            logo, íconos, manifest y service worker de la PWA
```
