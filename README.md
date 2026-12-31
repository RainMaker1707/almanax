# Almanax

Un potager en Belgique : on dessine son jardin, on voit ses zones de soleil et d'ombre, on y place ses cultures.

```
python Almanax             # depuis le dossier parent, ou : python .
```

Puis ouvrir http://localhost:8050. Python 3.10 ou plus suffit, il n'y a rien à installer. `--port` change le port.

Le site marche aussi sur téléphone : un doigt déplace le plan, deux doigts zooment. Toucher une planche la choisit : on peut alors la déplacer, et une petite barre permet de la copier, de la supprimer ou d'ouvrir ses cultures. Le panneau se replie en le glissant vers le bas. Une culture se maintient, puis se glisse.

## Où est le jardin

Dans le navigateur, sur l'appareil où il a été dessiné. Rien n'est envoyé au serveur, et chaque visiteur a son propre jardin.

- Le menu ⋯ l'enregistre dans un fichier et le rouvre : pour en garder une copie, ou le passer du PC au téléphone.
- Effacer les données du navigateur efface le jardin. Safari le fait seul après 7 jours sans visite, sauf si le site est ajouté à l'écran d'accueil.

## Mettre en ligne avec GitHub Pages

Dans le dépôt : Settings > Pages > Source : GitHub Actions. Ensuite, chaque envoi sur `main` publie `site/` (`.github/workflows/pages.yml`).

## Mettre en ligne avec nginx

Le site entier est le dossier `site/` : que des fichiers, sans base de données ni Python sur le serveur.

1. Copier le contenu de `site/`, et lui seul, dans `/var/www/almanax`. Le dossier `data/` ne doit pas partir en ligne.
2. Copier `nginx.conf` dans `/etc/nginx/conf.d/almanax.conf` et y changer `server_name`.
3. `sudo nginx -t && sudo systemctl reload nginx`
4. HTTPS : `sudo certbot --nginx -d le-nom-du-site`

Une mise à jour : copier de nouveau `site/`. Les jardins des visiteurs ne sont pas touchés, tant que l'adresse du site reste la même.

## Ce qu'on y fait

1. **Contour** : tirer un rectangle, ou cliquer à chaque angle.
2. **Orientation** : tourner la rose des vents.
3. **Zones** : planches, serre, petits fruits, allées… dessinées, ou glissées sur le plan.
4. **Ce qui fait de l'ombre** : maison, mur, haie, arbres, avec leur hauteur. Un grillage, lui, laisse passer le soleil. Un arbre peut porter des fruits : ils comptent dans les récoltes, le calendrier et la conservation.
5. **Cultures** : glissées sur les planches. Les mieux adaptées au soleil de la zone viennent d'abord. Haricots, pois, tomates et capucines ont un bouton « Nain » une fois sur la planche.
   Plusieurs cultures se partagent la planche. Avec le bouton « Après », une culture vient à la suite des autres dans la même année et a toute la planche : son semis peut se faire pendant la récolte de la précédente, mais chacune pousse seule (`site/seasons.js`).
6. **Rotation** : les deux années suivantes sont proposées d'après la première, et se changent à la main. Les vivaces restent en place.
7. **Calendrier** : quoi semer, planter et récolter chaque mois.
8. **Récoltes** : les kilos attendus, par type et par mois, et combien de personnes ils nourrissent en légumes et en féculents.
9. **Conservation** : où, comment et combien de temps garder chaque récolte (`site/keeping.json`).

Classes : ensoleillé à partir de 6 h de soleil direct par jour, mi-ensoleillé de 3 à 6 h, ombragé en dessous.

## Bon à savoir

- Le soleil est celui du centre de la Belgique, le 15 de chaque mois, par ciel dégagé. Le sol est supposé plat.
- Seul ce qui est ajouté sur le plan fait de l'ombre.
- La lumière qui traverse les arbres est une estimation (`THROUGH` dans `site/sun.js`).
- Les dates, distances et rendements des cultures sont indicatifs. Ils se corrigent dans `site/crops.json`.

## Code

`almanax/solarmap/` est copié sans changement de Solarmap : `sun.py` (position du soleil) et `zones/` (heure d'été).
`python -m almanax.sky` recalcule `site/sun.json`, la position du soleil dont se sert la page. C'est la même toutes les années, à un demi-degré près.
`python tests/measure_shade.py` mesure la vitesse des ombres et la compare à l'ancien calcul et à la limite de l'écran.

Dans `site/`, `sun.js` calcule les ombres, `plan.js` dessine le plan, `rotation.js` propose les années suivantes, `panel.js`, `calendar.js`, `harvest.js` et `keeping.js` le reste.

Tests : `python -m pytest`. Ceux de la page demandent Edge ou Chrome.
