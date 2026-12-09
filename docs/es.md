# Hanwha Wisenet

Integra las **cámaras Hanwha Vision (Wisenet)** en Gladys, **en local**,
mediante su interfaz SUNAPI: imágenes de las cámaras, movimiento, personas y
vehículos detectados por las cámaras IA, las reglas de análisis de vídeo
(cruce de línea, intrusión, merodeo…), detección de sonido, sabotaje, entradas
y salidas de alarma. Sin cuenta en la nube, nada sale de su red.

> **Developed without the hardware: feedback welcome.** Esta integración se
> escribió a partir de las convenciones SUNAPI publicadas por Hanwha Vision y
> por clientes SUNAPI de código abierto, y se probó contra una cámara simulada,
> sin una cámara Wisenet a mano. Si algo no funciona como se describe, abra una
> incidencia en
> [github.com/guim31/gladys-wisenet/issues](https://github.com/guim31/gladys-wisenet/issues)
> con los registros de la integración (`LOG_LEVEL=debug`).
>
> Esta integración no está afiliada a Hanwha Vision. Wisenet es una marca de
> Hanwha Vision Co., Ltd.

Lo que añade a la integración genérica **ONVIF**: las detecciones IA
(persona, vehículo) y las reglas de análisis de vídeo como sensores propios,
la detección de sonido, las entradas y salidas de alarma, e imágenes que la
propia cámara ajusta para Gladys, todo mediante la interfaz nativa de la
cámara.

## Lo que necesita

- Una cámara Wisenet (series X, Q, P, T o L, y los antiguos modelos Samsung
  SNx) o un grabador que Gladys alcance en su red, con su página web operativa
  (puerto 80, o 443 en HTTPS).
- Una **cuenta local** de la cámara. La primera cuenta es `admin`; es mejor
  crear una cuenta de **usuario** dedicada a Gladys. Dele el permiso de ver el
  vídeo y, si una escena debe accionar las salidas, el permiso sobre las
  salidas de alarma.
- Gladys **5.1 o posterior**.

## Puesta en marcha

### Ajustes

En Gladys, abra la integración y luego su pestaña **Configuración**:

- **Direcciones de las cámaras**: una o varias direcciones, separadas por
  comas: `192.168.1.90`, `192.168.1.91:8080`, `https://192.168.1.92`. No ponga
  nunca la contraseña en la dirección.
- **Nombre de usuario** y **Contraseña**: la misma cuenta en todas las cámaras.
- **Detecciones leídas cada**: 1, 2 (por defecto), 5 o 10 segundos. La
  integración lee el estado de los eventos de cada cámara a ese ritmo.
- **Imagen de las cámaras actualizada cada**: 1, 5 (por defecto), 15 o
  60 minutos, o **Solo en una detección**.
- **Permitir que las escenas accionen las salidas de alarma**: desactivado por
  defecto. Una salida puede abrir un portón o activar una sirena: actívelo solo
  si una escena lo necesita.
- **Idioma de los nombres de dispositivos**: inglés, francés (por defecto),
  alemán o español. Los nombres se fijan al añadir un dispositivo a Gladys.

Una cámara Wisenet **bloquea una cuenta tras cinco contraseñas erróneas**. Por
eso una contraseña rechazada una vez nunca se vuelve a intentar sola:
corríjala en la configuración (o espere a que la cámara desbloquee la cuenta)
y pulse **Probar la conexión**.

### Acciones de configuración

- **Probar la conexión**: vuelve a leer cada cámara e indica, para cada una,
  su modelo y su número de canales, o qué falla.
- **Mostrar la dirección del flujo de vídeo**: la dirección RTSP de una
  cámara, para la integración «Cámara RTSP» de Gladys si quiere el vídeo en
  directo. La contraseña nunca se muestra: sustituya `PASSWORD` usted mismo.

Abra después la pestaña **Descubrimiento** y añada las cámaras que desee.

## Los dispositivos

Un dispositivo Gladys por **canal**: una cámara tiene uno, una cámara
multisensor (serie PNM) o un grabador tienen varios
(`Wisenet PNM-9084RQZ cámara 2`). Cada dispositivo tiene, **solo cuando la
cámara lo anuncia**:

- **Imagen**: la imagen de la cámara (vea «Actualización y límites»);
- **En línea**: encendido mientras la cámara responde;
- **Movimiento**: la detección de movimiento;
- **Persona** y **Vehículo**: la detección de objetos de las cámaras IA;
- **Análisis de vídeo**: encendido mientras una regla de análisis de vídeo de
  la cámara está activa (cruce de línea, intrusión, entrada, salida,
  aparición, desaparición, merodeo);
- **Detección de sonido**: la detección de nivel sonoro y la clasificación de
  sonidos de las cámaras IA (grito, disparo, explosión, rotura de cristal);
- **Sabotaje**: la cámara fue movida, tapada o deslumbrada;
- **Entrada de alarma 1**, **Entrada de alarma 2**…: las entradas de alarma de
  la cámara (en el primer canal);
- **Salida de alarma 1**…: el estado de las salidas de alarma, solo lectura
  (en el primer canal).

Una detección activada más tarde en la cámara (una regla IA, una nueva regla
de análisis) aparece tras la lectura siguiente: pulse **Actualizar** en la
pestaña Descubrimiento.

## Panel

El widget **Wisenet** muestra las cámaras en línea, el número de detecciones
de las últimas 24 horas, las últimas detecciones con la imagen tomada en ese
momento y el estado de cada cámara. Sus ajustes: una cámara o todas, y dos
interruptores para ocultar la lista de detecciones o los estados. La lista
incluye personas, vehículos, análisis de vídeo, sabotaje y entradas de alarma;
el movimiento solo para las cámaras que no detectan ni personas ni vehículos;
nunca el sonido. Empieza vacía al reiniciar la integración.

El recuadro de cámara de Gladys muestra la **Imagen** de una cámara.

## Escenas

### Disparadores

- **Detección de una cámara Wisenet**: una cámara detectó algo. Filtros: la
  cámara (vacío: cualquiera) y las detecciones (movimiento, persona, vehículo,
  análisis de vídeo, detección de sonido, sabotaje, entrada de alarma).
  Variables: el nombre de la cámara, la detección y el número de la entrada de
  alarma. Para el movimiento, las personas, los vehículos, el análisis y el
  sabotaje, la imagen de la cámara se actualiza antes de que empiece la
  escena: una acción «enviar una imagen de cámara» envía lo que vio la cámara.
  Como máximo un disparo por cámara y detección cada 10 segundos.
- **Cámara Wisenet sin conexión**: una cámara dejó de responder (dos lecturas
  seguidas).

Los sensores de los dispositivos también sirven en las escenas («Persona» se
enciende), sin la imagen nueva.

### Acciones

- **Actualizar la imagen de una cámara Wisenet**: una imagen nueva al
  instante, por ejemplo antes de «enviar una imagen de cámara».
- **Accionar una salida de alarma Wisenet**: salida 1 a 4, activada 1 segundo
  (por defecto), activada 5 segundos, activada o desactivada. **Rechazada salvo
  autorización** en la configuración. La orden se envía una vez, nunca se
  repite.

### Ideas de escenas

- Una persona ante la cámara del portón de noche: enviar su imagen por
  Telegram.
- Un vehículo en la entrada: encender la luz exterior.
- Un sabotaje o una cámara sin conexión con la alarma armada: avisar a todos.
- Una entrada de alarma (un contacto de puerta cableado a la cámara): activar
  la sirena con **Accionar una salida de alarma Wisenet**.

## Vídeo en directo

Gladys muestra imágenes, no vídeo. Para el directo, añada la cámara a la
integración «Cámara RTSP» de Gladys con la dirección que da **Mostrar la
dirección del flujo de vídeo** (perfil 2, puerto 554; una cámara multisensor
tiene una dirección por canal).

## Actualización y límites

- Detecciones: cada 1 a 10 segundos (ajuste), una pequeña petición por
  cámara. Una detección más corta que el intervalo puede perderse: elija
  1 segundo para los eventos breves.
- Imágenes: al ritmo elegido, en cada detección que actualiza la imagen, en
  una acción de escena y cuando Gladys pide una; 12 imágenes por minuto y
  cámara como máximo. La cámara toma la imagen con la resolución de un perfil
  de vídeo: la integración elige el perfil más pequeño de al menos 480 píxeles
  de ancho (a menudo «MOBILE»), luego el más pequeño de todos, para que la
  imagen quepa en los 150 KB que acepta Gladys.
- Los valores solo se envían cuando cambian, y cada 6 horas de todos modos.
- Gladys nunca consulta los dispositivos: la integración lee las cámaras ella
  misma.

## Solución de problemas

- **«Contraseña rechazada»**: compruebe el nombre de usuario y la contraseña,
  y luego **Probar la conexión**. Cinco contraseñas erróneas bloquean la
  cuenta en la cámara un tiempo: espere y vuelva a probar.
- **«Esta dirección no responde como una cámara Wisenet»**: la dirección no es
  de una cámara Wisenet, o un proxy responde en su lugar.
- **Sin imagen**: añada un perfil de vídeo pequeño (640×360, por ejemplo) en
  la cámara; una imagen 4K es demasiado grande para Gladys.
- **Falta una detección**: actívela en la cámara (ajustes de eventos) y pulse
  **Actualizar** en la pestaña Descubrimiento.
- Registros: `LOG_LEVEL=debug` muestra cada lectura. La contraseña nunca se
  escribe.

## Límites

- Desarrollada y probada sin cámara real: los nombres de las claves de eventos
  de algunos firmwares (grabadores, antiguos modelos Samsung, últimos modelos
  IA) pueden variar; comuníquelos.
- Los eventos se leen a intervalos, no se reciben en flujo: una detección muy
  breve puede perderse.
- La orden de las salidas de alarma (`io.cgi`) sigue la convención SUNAPI y no
  pudo comprobarse en una cámara real.
- Sin control PTZ, sin grabaciones, sin búsqueda de las cámaras en la red:
  introduzca su dirección.
- Grabadores: los canales se leen como los de una cámara multisensor, sin
  probar.
