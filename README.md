# FerMoment

**Cada momento merece ser recordado.** Una creación de Ferrapp.

FerMoment es un producto independiente: tiene identidad, enlaces públicos y datos propios. Ferrapp aparece únicamente como firma discreta en el pie de página.

## Funciones iniciales

- Crear un espacio con nombre y fecha de apertura opcional.
- Compartir un enlace público para que invitados dejen dedicatorias sin registrarse.
- Dedicatorias de hasta 5.000 caracteres y opción de participar anónimamente.
- Código privado del propietario; los mensajes no se muestran a los invitados.
- Los regalos permanecen ocultos hasta la fecha elegida.
- API Express, validación Zod, Helmet, límite de solicitudes y PostgreSQL.

## Desarrollo

```bash
npm install
npm run dev
```

## Producción

Configurar `DATABASE_URL` con PostgreSQL antes de iniciar el servicio. El servidor se niega a arrancar en producción sin base persistente para evitar perder regalos en reinicios. En Render: Node, build `npm install && npm run build`, start `npm start`, health check `/api/health`.

No reutilizar la base de datos ni el servicio de Ferrapp. La base de FerMoment debe ser exclusiva.
