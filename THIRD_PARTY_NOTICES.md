# Avisos de terceros

Universal Mobile CLI no incluye código de los proyectos que integra. Los llama como programas externos o los usa como
paquetes instalados en el proyecto del usuario, cada uno bajo su propia licencia:

- Capacitor, Copyright 2017-present Drifty Co. MIT. https://github.com/ionic-team/capacitor
- native-run, MIT. https://github.com/ionic-team/native-run
- go-ios, MIT. https://github.com/danielpaulus/go-ios
- xtool, Copyright (c) 2024 Kabir Oberai. MIT. https://github.com/xtool-org/xtool
- Apache Cordova, Copyright 2012 The Apache Software Foundation. Apache-2.0. https://github.com/apache/cordova-cli
- Deploid, MIT según su package.json. https://github.com/vardirhq/deploid
- goapk, sin licencia declarada: no se redistribuye. https://github.com/zapstore/goapk

`templates/android-lightweight/classes.dex` se compila desde el código Java de esta misma carpeta, contra las
bibliotecas de Android Open Source Project (Apache-2.0), que no se incluyen en el resultado.

Las estructuras de AndroidManifest.xml binario, resources.arsc y APK Signature Scheme v2 siguen la documentación y las
cabeceras públicas de Android Open Source Project.
