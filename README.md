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
Requisitos: Node.js 22.5 o superior (usa el SQLite que trae Node; no hay que instalar base de datos).
```bash
npm install
npm run dev        # http://localhost:3000
```
Los datos quedan en `data/flux.db` (no se sube al repositorio). Para conectar una IA o WhatsApp, copia `.env.example` como `.env.local` y complétalo.

## Estructura
```
lib/flux.js        motor de Flux (guion, IA, entrenamiento, conversaciones)
lib/ai.js          proveedor de IA compatible con OpenAI + tope diario
lib/text.js        preguntas frecuentes, bajas y barreras de contenido
lib/whatsapp.js    WhatsApp Cloud API (envío, firma del webhook)
lib/db.js          SQLite (node:sqlite) y entrenamiento de fábrica
app/               pantallas (Chats, Entrenador, Laboratorio, Ajustes) y API
public/            logo, íconos, manifest y service worker de la PWA
```
