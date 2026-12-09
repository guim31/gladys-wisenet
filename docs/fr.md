# Hanwha Wisenet

Intègre les **caméras Hanwha Vision (Wisenet)** à Gladys, **en local**, par
leur interface SUNAPI : images des caméras, mouvement, personnes et véhicules
vus par les caméras IA, règles d'analyse vidéo (franchissement de ligne,
intrusion, maraudage…), détection sonore, sabotage, entrées et sorties
d'alarme. Aucun compte cloud, rien ne sort de votre réseau.

> **Developed without the hardware: feedback welcome.** Cette intégration a été
> écrite d'après les conventions SUNAPI publiées par Hanwha Vision et par des
> clients SUNAPI open source, et testée contre une caméra simulée, sans caméra
> Wisenet sous la main. Si quelque chose ne marche pas comme décrit, ouvrez un
> ticket sur
> [github.com/guim31/gladys-wisenet/issues](https://github.com/guim31/gladys-wisenet/issues)
> avec les logs de l'intégration (`LOG_LEVEL=debug`).
>
> Cette intégration n'est pas affiliée à Hanwha Vision. Wisenet est une marque
> de Hanwha Vision Co., Ltd.

Ce qu'elle ajoute à l'intégration générique **ONVIF** : les détections IA
(personne, véhicule) et les règles d'analyse vidéo en capteurs distincts, la
détection sonore, les entrées et sorties d'alarme, et des images
dimensionnées pour Gladys par la caméra elle-même, le tout par l'interface
native de la caméra.

## Ce qu'il vous faut

- Une caméra Wisenet (séries X, Q, P, T ou L, et les anciens modèles Samsung
  SNx) ou un enregistreur joignable par Gladys sur votre réseau, sa page web
  fonctionnelle (port 80, ou 443 en HTTPS).
- Un **compte local** de la caméra. Le premier compte est `admin` ; mieux vaut
  créer un compte **utilisateur** dédié à Gladys. Donnez-lui le droit de voir
  la vidéo et, si une scène doit piloter les sorties, le droit sur les sorties
  d'alarme.
- Gladys **5.1 ou plus récent**.

## Mise en route

### Réglages

Dans Gladys, ouvrez l'intégration, puis son onglet **Configuration** :

- **Adresses des caméras** : une ou plusieurs adresses, séparées par des
  virgules : `192.168.1.90`, `192.168.1.91:8080`, `https://192.168.1.92`. Ne
  mettez jamais le mot de passe dans l'adresse.
- **Nom d'utilisateur** et **Mot de passe** : le même compte sur toutes les
  caméras.
- **Détections lues toutes les** : 1, 2 (par défaut), 5 ou 10 secondes.
  L'intégration lit l'état des événements de chaque caméra à ce rythme.
- **Image des caméras rafraîchie toutes les** : 1, 5 (par défaut), 15 ou
  60 minutes, ou **Seulement à une détection**.
- **Autoriser les scènes à piloter les sorties d'alarme** : désactivé par
  défaut. Une sortie peut ouvrir un portail ou déclencher une sirène : ne
  l'activez que si une scène en a besoin.
- **Langue des noms d'appareils** : anglais, français (par défaut), allemand
  ou espagnol. Les noms sont fixés à l'ajout d'un appareil dans Gladys.

Une caméra Wisenet **bloque un compte après cinq mauvais mots de passe**. Un
mot de passe refusé une fois n'est donc jamais réessayé tout seul : corrigez-le
dans la configuration (ou attendez que la caméra débloque le compte), puis
cliquez sur **Tester la connexion**.

### Actions de configuration

- **Tester la connexion** : relit chaque caméra et indique, pour chacune, son
  modèle et son nombre de canaux, ou ce qui ne va pas.
- **Afficher l'adresse du flux vidéo** : l'adresse RTSP d'une caméra, pour
  l'intégration « Caméra RTSP » de Gladys si vous voulez la vidéo en direct. Le
  mot de passe n'est jamais affiché : remplacez `PASSWORD` vous-même.

Ouvrez ensuite l'onglet **Découverte** et ajoutez les caméras voulues.

## Les appareils

Un appareil Gladys par **canal** : une caméra en a un, une caméra
multicapteur (série PNM) ou un enregistreur en a plusieurs
(`Wisenet PNM-9084RQZ caméra 2`). Chaque appareil a, **seulement quand la
caméra l'annonce** :

- **Image** : l'image de la caméra (voir « Rafraîchissement et limites ») ;
- **En ligne** : allumé tant que la caméra répond ;
- **Mouvement** : la détection de mouvement ;
- **Personne** et **Véhicule** : la détection d'objets des caméras IA ;
- **Analyse vidéo** : allumé tant qu'une règle d'analyse vidéo de la caméra est
  active (franchissement de ligne, intrusion, entrée, sortie, apparition,
  disparition, maraudage) ;
- **Détection sonore** : la détection de niveau sonore, et la classification
  des sons des caméras IA (cri, coup de feu, explosion, bris de verre) ;
- **Sabotage** : la caméra a été déplacée, masquée ou éblouie ;
- **Entrée d'alarme 1**, **Entrée d'alarme 2**… : les entrées d'alarme de la
  caméra (sur le premier canal) ;
- **Sortie d'alarme 1**… : l'état des sorties d'alarme, en lecture seule (sur
  le premier canal).

Une détection activée plus tard sur la caméra (une règle IA, une nouvelle
règle d'analyse) apparaît après la lecture suivante : cliquez sur **Mettre à
jour** dans l'onglet Découverte.

## Tableau de bord

Le widget **Wisenet** montre les caméras en ligne, le nombre de détections
des dernières 24 heures, les dernières détections avec l'image prise à ce
moment, et l'état de chaque caméra. Ses réglages : une caméra ou toutes, et
deux interrupteurs pour masquer la liste des détections ou les états. La liste
garde personnes, véhicules, analyse vidéo, sabotage et entrées d'alarme ; le
mouvement seulement pour les caméras qui ne détectent ni personnes ni
véhicules ; jamais le son. Elle repart vide au redémarrage de l'intégration.

La boîte caméra de Gladys affiche l'**Image** d'une caméra.

## Scènes

### Déclencheurs

- **Détection d'une caméra Wisenet** : une caméra a détecté quelque chose.
  Filtres : la caméra (vide : n'importe laquelle) et les détections
  (mouvement, personne, véhicule, analyse vidéo, détection sonore, sabotage,
  entrée d'alarme). Variables : le nom de la caméra, la détection, et le numéro
  de l'entrée d'alarme. Pour le mouvement, les personnes, les véhicules,
  l'analyse et le sabotage, l'image de la caméra est rafraîchie avant le début
  de la scène : une action « envoyer une image de caméra » envoie ce que la
  caméra a vu. Un déclenchement par caméra et par détection toutes les
  10 secondes au plus.
- **Caméra Wisenet hors ligne** : une caméra ne répond plus (deux lectures de
  suite).

Les capteurs des appareils servent aussi dans les scènes (« Personne »
s'allume), sans l'image fraîche.

### Actions

- **Rafraîchir l'image d'une caméra Wisenet** : une image fraîche tout de
  suite, par exemple avant « envoyer une image de caméra ».
- **Piloter une sortie d'alarme Wisenet** : sortie 1 à 4, activée 1 seconde
  (par défaut), activée 5 secondes, activée ou désactivée. **Refusé sauf
  autorisation** dans la configuration. La commande est envoyée une fois, jamais
  répétée.

### Idées de scènes

- Une personne devant la caméra du portail la nuit : envoyer son image sur
  Telegram.
- Un véhicule dans l'allée : allumer l'éclairage extérieur.
- Un sabotage ou une caméra hors ligne quand l'alarme est armée : prévenir tout
  le monde.
- Une entrée d'alarme (un contact de porte câblé sur la caméra) : lancer la
  sirène avec **Piloter une sortie d'alarme Wisenet**.

## Vidéo en direct

Gladys affiche des images, pas de vidéo. Pour le direct, ajoutez la caméra
dans l'intégration « Caméra RTSP » de Gladys avec l'adresse donnée par
**Afficher l'adresse du flux vidéo** (profil 2, port 554 ; une caméra
multicapteur a une adresse par canal).

## Rafraîchissement et limites

- Détections : toutes les 1 à 10 secondes (réglage), une petite requête par
  caméra. Une détection plus courte que l'intervalle peut être manquée :
  choisissez 1 seconde pour les événements brefs.
- Images : au rythme choisi, à chaque détection qui rafraîchit l'image, sur
  une action de scène et quand Gladys en demande une ; 12 images par minute et
  par caméra au plus. La caméra prend l'image à la résolution d'un profil
  vidéo : l'intégration choisit le plus petit profil d'au moins 480 pixels de
  large (souvent « MOBILE »), puis le plus petit de tous, pour que l'image tienne
  dans les 150 Ko acceptés par Gladys.
- Les valeurs ne sont envoyées que quand elles changent, et toutes les 6 heures
  de toute façon.
- Gladys n'interroge jamais les appareils : l'intégration lit les caméras
  elle-même.

## Dépannage

- **« Mot de passe refusé »** : vérifiez le nom d'utilisateur et le mot de
  passe, puis **Tester la connexion**. Cinq mauvais mots de passe bloquent le
  compte sur la caméra un moment : attendez, puis testez à nouveau.
- **« Cette adresse ne répond pas comme une caméra Wisenet »** : l'adresse
  n'est pas celle d'une caméra Wisenet, ou un proxy répond à sa place.
- **Pas d'image** : ajoutez un petit profil vidéo (640×360, par exemple) sur la
  caméra ; une image 4K est trop lourde pour Gladys.
- **Une détection manque** : activez-la dans la caméra (réglages des
  événements), puis cliquez sur **Mettre à jour** dans l'onglet Découverte.
- Logs : `LOG_LEVEL=debug` montre chaque lecture. Le mot de passe n'est jamais
  écrit.

## Limites

- Développée et testée sans vraie caméra : les noms des clés d'événements de
  certains firmwares (enregistreurs, anciens modèles Samsung, derniers modèles
  IA) peuvent différer ; signalez-les.
- Les événements sont lus à intervalles, pas reçus en flux : une détection très
  brève peut être manquée.
- La commande des sorties d'alarme (`io.cgi`) suit la convention SUNAPI et n'a
  pas pu être vérifiée sur une vraie caméra.
- Pas de pilotage PTZ, pas d'enregistrements, pas de recherche des caméras sur
  le réseau : saisissez leur adresse.
- Enregistreurs : les canaux sont lus comme ceux d'une caméra multicapteur,
  sans test.
