# Etapa "ligero": solo Node.js. Etapa "completo": agrega JDK 21 para el motor estándar.
# El Android SDK NO va en la imagen: su licencia la aceptas tú. Se monta el tuyo (versión Linux).
#
#   pnpm pack:cli
#   docker build -f docker/Dockerfile --target ligero -t universal-mobile:ligero .
#   docker run --rm -u "$(id -u):$(id -g)" \
#     -v "$PWD/examples/react-vite:/app" -v "$HOME/.universal-mobile:/claves" universal-mobile:ligero build android
FROM node:24-trixie-slim AS ligero
COPY dist-packages/universal-mobile-cli-*.tgz /tmp/cli.tgz
RUN npm install -g /tmp/cli.tgz && rm /tmp/cli.tgz
# La clave de depuración vive fuera del proyecto: si se pierde, no podrás actualizar la app de prueba ya instalada.
ENV UNIVERSAL_MOBILE_HOME=/claves
WORKDIR /app
ENTRYPOINT ["mobile"]

#   docker run --rm -v "$PWD:/app" -v "$ANDROID_HOME:/sdk" universal-mobile:completo build android --engine standard
FROM ligero AS completo
RUN apt-get update && apt-get install -y --no-install-recommends openjdk-21-jdk-headless && rm -rf /var/lib/apt/lists/*
ENV ANDROID_HOME=/sdk
