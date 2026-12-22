# Dependencias, licencias y limitaciones

## Lo que viaja con la CLI

| Paquete | Versión probada | Licencia | Uso |
| --- | --- | --- | --- |
| commander | 15.1.0 | MIT | Comandos |
| zod | 4.6.7 | MIT | Configuración |
| cross-spawn | 7.1.2 | MIT | Ejecutar programas en Windows |
| node-forge | 1.4.5 | BSD-3-Clause o GPL-2.0 (se usa bajo BSD-3-Clause) | Leer y crear claves PKCS#12 |

npm las instala como dependencias; no se copian dentro del paquete. Para desarrollar: TypeScript (Apache-2.0), esbuild, Vitest y jsdom (MIT). Nada es de pago.

## Los siete proyectos

| Proyecto | Licencia | Comprobación | Cómo se usa |
| --- | --- | --- | --- |
| Capacitor | MIT | Archivo `LICENSE` | Paquetes npm del proyecto del usuario |
| Cordova CLI | Apache-2.0 | `LICENSE` y `NOTICE` | Programa externo |
| native-run | MIT | Archivo `LICENSE` | Programa externo |
| go-ios | MIT | Archivo `LICENSE` | Programa externo |
| xtool | MIT | Archivo `LICENSE.md` | Programa externo |
| Deploid | MIT declarada | Solo en `package.json`; **no hay archivo de licencia** y varios paquetes internos no la declaran | Programa externo |
| goapk | **Ninguna** | No hay archivo, cabecera ni mención en todo el repositorio | Programa externo, opcional |

No se copió código de ninguno. Para incorporar código de goapk harían falta el permiso o una licencia de sus autores; con Deploid conviene pedirles que agreguen el archivo.

La licencia MIT de esta CLI es una propuesta, con titular genérico: decide el nombre y la licencia antes de publicarla.

## Limitaciones

**Motor ligero**
- Sin plugins nativos ni AAB. Ofrece las API web del WebView: ubicación, cámara, micrófono y archivos, si declaras el permiso en `android.permissions`.
- Los service workers no se registran. La app funciona sin conexión igual, porque sus archivos van adentro.
- Una app servida en `https` no puede llamar a una API en `http`.
- `targetSdk` hasta 35. Los videos locales no admiten saltar a un punto.
- `minSdk`, `targetSdk`, `permissions` e `icon` de la configuración se aplican en este motor. En el estándar mandan `android/variables.gradle` y `AndroidManifest.xml`, y el icono se copia solo al crear la carpeta `android/`.

**General**
- Next.js, SvelteKit y Angular deben exportar archivos estáticos: nada de lo que corre en un servidor funciona dentro de la app.
- Empaquetar un sitio remoto necesita conexión. Apple suele rechazar apps que solo muestran una web.
- Las claves deben ser RSA en PKCS#12. El formato JKS antiguo hay que convertirlo.
- El icono debe ser PNG cuadrado, y para iOS sin transparencia. En los proyectos iOS de Capacitor hay que ponerlo a mano en `Assets.xcassets`.

**Marcas y tiendas**
- Las cuentas de Google Play y del programa de desarrolladores de Apple son tuyas y pueden tener costo.
