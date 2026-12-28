# Sales Tech · Datapar

App independiente con el entrenamiento del equipo comercial de Datapar (en español): videos de las reglas de Sandler, diapositivas (PDF y Google Slides), quiz con registro de notas y fichas del observador.

- Cloudflare Worker + archivos estáticos en `public/`.
- Solo entra quien tiene correo `@datapar.com.py` (Cloudflare Access). Sin la configuración de Access, el Worker no muestra nada.
- Las notas del quiz se guardan en Cloudflare KV (binding `NOTAS`). El panel del gestor (`/painel.html`) solo lo ven los correos de `GESTORES` en `wrangler.jsonc`.

## Puesta en marcha (una sola vez)

1. **Secrets de GitHub** (Settings > Secrets and variables > Actions): `CLOUDFLARE_API_TOKEN` (plantilla *Edit Cloudflare Workers*, con permiso de KV) y `CLOUDFLARE_ACCOUNT_ID`. Son los mismos del repositorio `painel-metas`.
2. **Primera publicación:** pestaña Actions > deploy > Run workflow. La dirección queda como `https://sales-tech-datapar.<tu-cuenta>.workers.dev`.
3. **Login:** Workers & Pages > sales-tech-datapar > Settings > Domains & Routes > `workers.dev` > *Enable Cloudflare Access*. Permite solo correos que terminen en `@datapar.com.py`. Copia el **AUD** y el dominio del equipo, complétalos en `ACCESS_AUD` y `ACCESS_TEAM` de `wrangler.jsonc`, haz commit y publica otra vez.
4. **Tarjeta en la Business Platform:** agrega el enlace de la dirección del paso 3.

## Nota sobre privacidad
El repositorio es público por decisión del propietario, y contiene las metas de enero, las diapositivas, las fichas y los videos. Si cambia de opinión, puede pasarlo a *Private* en Settings > General sin afectar la publicación.
