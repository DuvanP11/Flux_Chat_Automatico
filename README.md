# Flux · Chat automático de Fluxa

Bandeja de chats al estilo WhatsApp donde **Flux**, el agente de Fluxa, atiende a cada cliente: saluda, responde las preguntas frecuentes, sondea como un asesor, propone, cierra la venta y la registra. Solo pasa el chat a una persona si el cliente lo pide o si necesita algo que Flux no puede responder, y lo deja solo en el área que corresponde. Se instala como app (PWA) en Windows, Linux, macOS, Android, iPhone y iPad.

## Módulos
- **Chats**: lista con filtros, conversación y ficha del cliente (interés, etapa, respuestas filtro). «Tomar el chat» pausa a Flux; «Devolver a Flux» lo reactiva. Los *chats de prueba* permiten escribir como cliente.
- **Entrenador IA**: lo que Flux sabe (empresa, productos, cliente objetivo, tono, qué evitar), preguntas filtro, preguntas frecuentes y lecciones.
- **Laboratorio**: conversas como cliente y corriges a Flux; cada corrección se guarda como lección y, si quieres, como pregunta frecuente.
- **Ajustes**: 4 paletas de colores, instalar como app, estado de la IA y de WhatsApp.

## Cómo responde Flux
1. «No me escriban» → se despide y cierra (sin IA).
2. Si hay una respuesta aprobada para lo que preguntan, la usa tal cual (sin IA).
3. El sondeo y los datos de cierre los lleva con plantillas (sin IA). La IA queda para lo que la amerita: armar la propuesta, preguntas que no están aprobadas, objeciones nuevas y respuestas confusas; hasta 4 veces por chat y bajo el tope diario. Una barrera bloquea precios, cifras o enlaces inventados y que anuncie un asesor sin transferir.
4. Sin IA, o si falla: sigue el mismo plan con su comprensión propia. No gasta tokens.
5. Aprende de cada chat: guarda como plantilla las buenas frases de la IA y prefiere las que más cierran ventas; lo que responde un asesor queda en el Laboratorio para aprobarlo. Los datos (precios, plazos) nunca se agregan solos.

**Cierre.** Cuando el cliente acepta y da los datos, la oportunidad queda «ganada», el chat se marca «Venta cerrada», queda en el área de Ventas y Flux lo sigue atendiendo.

**Traspaso automático.** Pasa a una persona si el cliente la pide, si es un caso de otra área (factura, falla, reclamo…) o si Flux no puede responder. El área se elige por su nombre, por «Qué atiende» (FluxLink) y por el tema del chat. Se ajusta en Ajustes → Autonomía → `transferir_area`.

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
